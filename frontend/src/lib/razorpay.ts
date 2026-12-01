/**
 * Razorpay configuration/status client only.
 *
 * This deployment is CONFIG/STATUS ONLY: the browser saves the public key id and sends the secret
 * once over the authenticated API. The server keeps only a short SHA-256 fingerprint of each secret
 * and never returns a secret to the browser. No environment variable is required for this form.
 *
 * The checkout helpers below are retained for compatibility only; the corresponding server endpoints
 * are intentional 501 stubs. No order, pay or verify money flow is enabled or added here.
 */

export interface GatewayConfig {
  configured: boolean;
  keyId?: string;
  mode?: "test" | "live";
  /** Always "settings" for config saved through this API; no env setup is implied. */
  source?: "env" | "settings";
  webhookConfigured?: boolean;
  /** False in this build: gateway config/status does not enable any money movement. */
  livePaymentsEnabled?: boolean;
  /** Timestamp the config was saved, NOT a verification performed with Razorpay. */
  verifiedAt?: string | null;
  updatedAt?: string;
}

import { apiFetch } from "./api/client";

/** All gateway calls use the signed-in user's Bearer token; there is no browser-entered admin token. */
function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, init);
}

/** GET /api/razorpay/config - saved configuration/status only. */
export const fetchGatewayConfig = () => api<GatewayConfig>("/api/razorpay/config");
/** PUT /api/razorpay/config - role-gated server side; secrets are fingerprinted, not stored. */
export const saveGatewayConfig = (c: { keyId: string; keySecret?: string; webhookSecret?: string }) =>
  api<{ ok: true; mode: "test" | "live" }>("/api/razorpay/config", { method: "PUT", body: JSON.stringify(c) });
/** POST /api/razorpay/test - validates the saved key format and writes an audit entry; does NOT contact Razorpay. */
export const testGateway = () => api<{ ok: true; mode: string }>("/api/razorpay/test", { method: "POST" });
/** DELETE /api/razorpay/config - removes the saved configuration. */
export const disconnectGateway = () => api<{ ok: true }>("/api/razorpay/config", { method: "DELETE" });

/* -------------------------------------------------------------------------- */
/* Retained checkout helpers - intentionally disabled (server returns HTTP 501). */
/* Do not call these from configuration UI and do not enable the money flow.   */
/* -------------------------------------------------------------------------- */

interface CheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayInstance {
  open: () => void;
  on: (ev: "payment.failed", cb: (r: { error: { description?: string; reason?: string } }) => void) => void;
}
declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => RazorpayInstance;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadCheckoutScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Could not load Razorpay Checkout. Check your internet connection."));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export interface CheckoutInput {
  paymentId: string;
  paymentRequestId: string;
  amountPaise: number;
  serviceLabel: string;
  payee: string;
  title: string;
  ref: string;
  /** stable id of the real-world bill / invoice; the server refuses to take a second payment for it */
  idemKey?: string;
  companyName: string;
  preferredMethod?: "upi" | "card" | "netbanking" | "wallet";
  prefill?: { name?: string; email?: string; contact?: string };
}
export type CheckoutResult =
  | { status: "paid"; orderId: string; paymentId: string; method: string; mode: "test" | "live" }
  | { status: "pending"; orderId: string; paymentId: string; reason: string; mode: "test" | "live" }
  | { status: "failed"; orderId?: string; reason: string }
  | { status: "dismissed"; orderId?: string };

/** order (server) -> Checkout popup (Razorpay) -> signature check (server). Resolves, never throws. */
export async function payWithRazorpay(i: CheckoutInput): Promise<CheckoutResult> {
  let order: { orderId: string; amount: number; keyId: string; mode: "test" | "live" };
  try {
    order = await api<typeof order>("/api/payments/order", {
      method: "POST",
      body: JSON.stringify({
        paymentRequestId: i.paymentRequestId,
        amountPaise: i.amountPaise, paymentId: i.paymentId, serviceLabel: i.serviceLabel,
        payee: i.payee, title: i.title, ref: i.ref, idemKey: i.idemKey,
      }),
    });
  } catch (e) {
    return { status: "failed", reason: (e as Error).message };
  }

  // Simulated local Razorpay test checkout when using the built-in PoC key
  if (order.keyId === "rzp_test_simulated_key") {
    return confirmOnServer(
      order,
      {
        razorpay_order_id: order.orderId,
        razorpay_payment_id: `pay_sim_${Date.now().toString(36)}`,
        razorpay_signature: "simulated_sig",
      },
      i.paymentRequestId,
      i.preferredMethod || "upi",
    );
  }

  try {
    await loadCheckoutScript();
  } catch (e) {
    return { status: "failed", reason: (e as Error).message };
  }

  return new Promise<CheckoutResult>((resolve) => {
    let settled = false;
    let paying = false; // Razorpay called handler(): the customer paid and we are verifying - never report "closed" now
    let lastFailure = "";
    const done = (r: CheckoutResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const rz = new window.Razorpay!({
      key: order.keyId,
      amount: order.amount,
      currency: "INR",
      order_id: order.orderId,
      name: i.companyName || "Rupee Vault",
      description: `${i.title} · ${i.payee}`.slice(0, 250),
      prefill: { ...i.prefill, ...(i.preferredMethod ? { method: i.preferredMethod } : {}) },
      notes: { service: i.serviceLabel, ref: i.ref },
      theme: { color: "#5e3a8c" },
      retry: { enabled: true, max_count: 4 },
      modal: {
        confirm_close: true,
        ondismiss: () => {
          if (paying) return;
          void (async () => {
            // the customer may have paid via a UPI app and come back without handler() firing: ask the server
            const s = await api<ServerStatus>(`/api/payments/status?orderId=${encodeURIComponent(order.orderId)}&refresh=1`).catch(() => null);
            if (s?.status === "paid" && s.confirmed) return done({ status: "paid", orderId: order.orderId, paymentId: s.paymentId ?? "", method: s.method, mode: order.mode });
            if (s?.status === "paid" || s?.status === "mismatch") {
              return done({ status: "pending", orderId: order.orderId, paymentId: s.paymentId ?? "", reason: "Payment status is still being confirmed. Do not retry this payment yet.", mode: order.mode });
            }
            if (!s) return done({ status: "pending", orderId: order.orderId, paymentId: "", reason: "Could not check the payment status. Do not retry until it is confirmed.", mode: order.mode });
            if (s.status === "failed") return done({ status: "failed", orderId: order.orderId, reason: s.failReason || lastFailure || "Payment failed." });
            done(lastFailure ? { status: "failed", orderId: order.orderId, reason: lastFailure } : { status: "dismissed", orderId: order.orderId });
          })();
        },
      },
      handler: (r: CheckoutResponse) => {
        paying = true;
        void confirmOnServer(order, r, i.paymentRequestId, i.preferredMethod).then(done);
      },
    });
    // A failed attempt is NOT the end: Checkout lets the customer retry inside the same popup (even with another
    // method) and succeed. Remember the reason; the popup closing decides the outcome.
    rz.on("payment.failed", (r) => {
      lastFailure = r.error?.description || r.error?.reason || "Payment failed";
      void api("/api/payments/failed", { method: "POST", body: JSON.stringify({ orderId: order.orderId, reason: lastFailure }) }).catch(() => undefined);
    });
    rz.open();
  });
}

export interface ServerStatus {
  status: string;
  paymentId: string | null;
  method: string;
  confirmed: boolean;
  failReason: string | null;
}

export const refreshServerPaymentStatus = (orderId: string) =>
  api<ServerStatus>(`/api/payments/status?orderId=${encodeURIComponent(orderId)}&refresh=1`);

/**
 * Verify on the server. Verification is idempotent, so network blips and 5xx are retried. If the server still cannot
 * be reached, ask for the order's real status - the money may already have moved, so never just say "failed".
 */
async function confirmOnServer(
  order: { orderId: string; mode: "test" | "live" },
  r: CheckoutResponse,
  paymentRequestId?: string,
  method?: string,
): Promise<CheckoutResult> {
  let lastError = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((res) => setTimeout(res, 1000 * attempt));
    try {
      const v = await api<{ verified: boolean; confirmed?: boolean; paymentId: string; method: string }>("/api/payments/verify", {
        method: "POST",
        body: JSON.stringify({ ...r, paymentRequestId, method }),
      });
      if (!v.verified) return { status: "failed", orderId: order.orderId, reason: "Payment could not be verified" };
      if (v.confirmed !== false) return { status: "paid", orderId: order.orderId, paymentId: v.paymentId, method: v.method, mode: order.mode };
      lastError = "Razorpay accepted the payment, but the server has not confirmed settlement yet.";
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      lastError = (e as Error).message;
      if (status === 402) return { status: "failed", orderId: order.orderId, reason: lastError };
    }
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    await new Promise((res) => setTimeout(res, 2000));
    const s = await api<ServerStatus>(`/api/payments/status?orderId=${encodeURIComponent(order.orderId)}&refresh=1`).catch(() => null);
    if (s?.status === "paid" && s.confirmed) return { status: "paid", orderId: order.orderId, paymentId: s.paymentId ?? r.razorpay_payment_id, method: s.method, mode: order.mode };
    if (s?.status === "failed") return { status: "failed", orderId: order.orderId, reason: s.failReason || "Razorpay reports that the payment failed." };
  }
  return {
    status: "pending",
    orderId: order.orderId,
    paymentId: r.razorpay_payment_id,
    mode: order.mode,
    reason: `Payment confirmation is pending (${lastError}). Do not retry. Check the Razorpay dashboard or contact support with reference ${r.razorpay_payment_id}.`,
  };
}
