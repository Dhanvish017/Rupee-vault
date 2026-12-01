/**
 * Payment records + maker-checker approvals. Every payment is collected through Razorpay Checkout.
 *
 *  - status: Created > Waiting for approval > Approved > Success / Failed
 *  - every request has a unique key, so a retry can never pay the same bill / invoice twice
 *  - maker-checker: large payments, and all salary / security-agency payments, need a second approval
 *    BEFORE the Razorpay popup is opened - no money moves for an unapproved payment
 *  - nothing is pre-filled: a fresh install has no payments and no budgets
 *
 * All money is integer paise. The proof that a payment is real is the Razorpay signature, checked on the server.
 * Payment requests, approvals, and budgets are persisted by the authenticated API.
 */
import { useSyncExternalStore } from "react";
import { loadProfile } from "../data/companyProfile";
import { payWithRazorpay, refreshServerPaymentStatus } from "./razorpay";
import { approvePaymentRequest, createPaymentRequest, deleteCompanyRecord, rejectPaymentRequest, saveCompanyRecord, type ApprovalRules } from "./auth";

export const APPROVAL_THRESHOLD_PAISE = 100000 * 100; // ₹1,00,000

export type PayStatus = "waiting_approval" | "approved" | "success" | "failed" | "rejected" | "pending_confirmation" | "mismatch" | "refunded" | "legacy_unverified";
export type MethodId = "razorpay";
export const METHOD_LABEL: Record<MethodId, string> = { razorpay: "Razorpay" };

export interface Line {
  label: string;
  paise: number;
  /** shown as a deduction, e.g. TDS */
  minus?: boolean;
}

export interface PaymentRequest {
  serviceId: string;
  serviceLabel: string;
  payeeName: string;
  payeeMark: string;
  title: string;
  lines: Line[];
  totalPaise: number;
  /** label only, e.g. "BBPS bill", "Vendor invoice" */
  rail: string;
  meta: { label: string; value: string }[];
  /** forces maker-checker approval (salary, security agency) */
  approvalRequired?: boolean;
  /** unique per real-world bill / invoice / month, used as the idempotency key */
  ref: string;
}

export interface PaymentRecord extends PaymentRequest {
  id: string;
  idemKey: string;
  methodId: MethodId;
  status: PayStatus;
  approvalNeeded: boolean;
  createdAt: string;
  updatedAt: string;
  txnId: string;
  /** Razorpay ids + how the payer paid (upi / card / netbanking / wallet) */
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  gatewayMethod?: string;
  gatewayMode?: "test" | "live";
  failReason?: string;
  legacySource?: "browser_storage";
}

interface State {
  /** optional monthly budget per service, in paise - set by the user, empty by default */
  budgets: Record<string, number>;
  payments: PaymentRecord[];
}

/** Services shown on the Budgets & Expenses screen. */
export const BUDGET_SERVICES: { id: string; label: string }[] = [
  { id: "software", label: "Software Subscriptions" },
  { id: "rent", label: "Office Rent" },
  { id: "electricity", label: "Electricity" },
  { id: "internet", label: "Internet / WiFi" },
  { id: "water", label: "Drinking Water" },
  { id: "housekeeping", label: "Housekeeping" },
  { id: "catering", label: "Catering" },
  { id: "maintenance", label: "Office Maintenance" },
  { id: "security", label: "Security / Salary" },
  { id: "cloud", label: "Cloud / Azure" },
  { id: "budget", label: "Employee Allowances" },
];

const KEY = "eruppee.ledger.v2";

let state: State = { budgets: {}, payments: [] };
const listeners = new Set<() => void>();

export function legacyBudgets(): Record<string, number> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const budgets = (parsed as { budgets?: unknown }).budgets;
    if (!budgets || typeof budgets !== "object" || Array.isArray(budgets)) return {};
    return Object.fromEntries(Object.entries(budgets).filter((entry): entry is [string, number] =>
      /^[a-z0-9_-]{1,64}$/.test(entry[0]) && Number.isSafeInteger(entry[1]) && entry[1] > 0));
  } catch { /* ignore */ }
  return {};
}
export function legacyPayments(): unknown[] {
  const raw = localStorage.getItem(KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Old browser payment data could not be read. It has been left in this browser; contact support before clearing storage.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Old browser payment data has an invalid format. It has been left in this browser.");
  }
  const payments = (parsed as { payments?: unknown }).payments;
  if (payments === undefined) return [];
  if (!Array.isArray(payments)) {
    throw new Error("Old browser payment history has an invalid format. It has been left in this browser.");
  }
  return payments;
}

function commit(next: State) {
  state = next;
  listeners.forEach((l) => l());
}
export function useLedger(): State {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);
}

export function hydrateLedger(data: Pick<State, "budgets" | "payments">) {
  commit({ budgets: data.budgets, payments: data.payments });
}

export function clearLegacyLedger() {
  localStorage.removeItem(KEY);
}

const uid = (p: string) => p + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e4).toString(36).toUpperCase();

export async function setBudget(serviceId: string, paise: number): Promise<void> {
  if (!/^[a-z0-9_-]{1,64}$/.test(serviceId) || !Number.isSafeInteger(paise) || paise < 0) {
    throw new Error("Budget details are invalid.");
  }
  if (paise > 0) await saveCompanyRecord("budgets", serviceId, { category: serviceId, amountPaise: paise });
  else if (state.budgets[serviceId] !== undefined) await deleteCompanyRecord("budgets", serviceId);
  const budgets = { ...state.budgets };
  if (paise > 0) budgets[serviceId] = paise; else delete budgets[serviceId];
  commit({ ...state, budgets });
}

/** Successful spend for a service (or all services) in a calendar month. */
export function spentInMonth(s: State, d: Date, serviceId?: string): number {
  return s.payments
    .filter((p) => p.status === "success" && (!serviceId || p.serviceId === serviceId))
    .filter((p) => { const t = new Date(p.updatedAt); return t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth(); })
    .reduce((a, p) => a + p.totalPaise, 0);
}

/* ------------------------------ payment engine ------------------------------ */

export const idemKeyOf = (r: PaymentRequest) => `${r.serviceId}|${r.payeeName}|${r.ref}`.toLowerCase();

/** Existing live (waiting or successful) payment for the same bill / invoice / month, if any. */
export function findDuplicate(r: PaymentRequest): PaymentRecord | undefined {
  const k = idemKeyOf(r);
  return state.payments.find((p) => p.idemKey === k && (
    p.status === "success" || p.status === "waiting_approval" || p.status === "approved" ||
    p.status === "pending_confirmation" || p.status === "mismatch" || p.status === "refunded"
  ));
}

export const needsApproval = (r: PaymentRequest, rules?: ApprovalRules) =>
  rules
    ? r.totalPaise > rules.thresholdPaise || rules.alwaysApprovalCategories.includes(r.serviceId)
    : !!r.approvalRequired || r.totalPaise > APPROVAL_THRESHOLD_PAISE;

export const paymentsFor = (s: State, serviceId: string) => s.payments.filter((p) => p.serviceId === serviceId);

/** Opens Razorpay Checkout for a record and returns the updated record (or null if the popup was closed). */
async function charge(
  rec: PaymentRecord,
  preferredMethod?: "upi" | "card" | "netbanking" | "wallet",
): Promise<PaymentRecord | null> {
  const company = loadProfile();
  const r = await payWithRazorpay({
    paymentId: rec.id,
    paymentRequestId: rec.id,
    amountPaise: rec.totalPaise,
    serviceLabel: rec.serviceLabel,
    payee: rec.payeeName,
    title: rec.title,
    ref: rec.ref,
    idemKey: rec.idemKey,
    companyName: company.companyName,
    preferredMethod,
    prefill: { name: company.companyName, email: company.email, contact: company.phone },
  });
  const now = new Date().toISOString();
  if (r.status === "dismissed") return null;
  if (r.status === "failed") return { ...rec, status: "failed", updatedAt: now, gatewayOrderId: r.orderId, failReason: r.reason };
  if (r.status === "pending") return {
    ...rec, status: "pending_confirmation", updatedAt: now, gatewayOrderId: r.orderId,
    gatewayPaymentId: r.paymentId, gatewayMode: r.mode, failReason: r.reason,
  };
  return {
    ...rec, status: "success", updatedAt: now, failReason: undefined,
    gatewayOrderId: r.orderId, gatewayPaymentId: r.paymentId, gatewayMethod: r.method, gatewayMode: r.mode,
  };
}

export interface SubmitResult {
  record: PaymentRecord | null;
  /** true when an identical payment already existed and nothing new was created */
  duplicate: boolean;
  /** true when the person closed the Razorpay popup without paying */
  dismissed?: boolean;
}

/**
 * Create a payment. Approval-needed payments are parked as "waiting_approval" and nothing is charged yet;
 * everything else opens Razorpay Checkout straight away.
 */
export async function submitPayment(
  req: PaymentRequest,
  preferredMethod?: "upi" | "card" | "netbanking" | "wallet",
): Promise<SubmitResult> {
  const dup = findDuplicate(req);
  if (dup) return { record: dup, duplicate: true };

  const now = new Date().toISOString();
  const id = uid("PAY-");
  const response = await createPaymentRequest({ ...req, id });
  const base: PaymentRecord = {
    ...response.record,
    ...req, idemKey: idemKeyOf(req), methodId: "razorpay",
    id: response.record.id,
    status: response.record.status,
    approvalNeeded: response.record.approvalNeeded,
    createdAt: response.record.createdAt || now,
    updatedAt: response.record.updatedAt || now,
    txnId: response.record.txnId || uid("ERP"),
  };
  if (response.record.status === "waiting_approval") {
    commit({ ...state, payments: [base, ...state.payments] });
    return { record: base, duplicate: response.duplicate };
  }
  const done = await charge(base, preferredMethod);
  if (!done) {
    const approved = { ...base, status: "approved" as const };
    commit({ ...state, payments: [approved, ...state.payments] });
    return { record: approved, duplicate: response.duplicate, dismissed: true };
  }
  commit({ ...state, payments: [done, ...state.payments] });
  return { record: done, duplicate: response.duplicate };
}

/** Checker approves a waiting payment: Razorpay Checkout opens now. Closing it leaves the payment waiting. */
export async function approvePayment(id: string, remote?: PaymentRecord): Promise<PaymentRecord | null> {
  const p = state.payments.find((x) => x.id === id) || remote;
  if (!p || (p.status !== "waiting_approval" && p.status !== "approved")) return null;
  let approved = p;
  if (p.status === "waiting_approval") {
    const response = await approvePaymentRequest(id);
    approved = { ...p, ...response.record };
    if (approved.status === "waiting_approval") {
      commit({ ...state, payments: [approved, ...state.payments.filter((x) => x.id !== id)] });
      return approved;
    }
  }
  const done = await charge(approved);
  const updated = done || { ...approved, status: "approved" as const, updatedAt: new Date().toISOString() };
  commit({ ...state, payments: [updated, ...state.payments.filter((x) => x.id !== id)] });
  return updated;
}

export async function rejectPayment(id: string, remote?: PaymentRecord): Promise<PaymentRecord> {
  const response = await rejectPaymentRequest(id);
  const updated = { ...(state.payments.find((x) => x.id === id) || remote), ...response.record };
  commit({ ...state, payments: [updated, ...state.payments.filter((x) => x.id !== id)] });
  return updated;
}

export async function refreshPaymentRecord(id: string): Promise<PaymentRecord> {
  const record = state.payments.find((payment) => payment.id === id);
  if (!record?.gatewayOrderId) throw new Error("This payment does not have a Razorpay order to refresh.");
  const server = await refreshServerPaymentStatus(record.gatewayOrderId);
  const status: PayStatus = server.status === "paid" && server.confirmed
    ? "success"
    : server.status === "failed"
      ? "failed"
      : server.status === "refunded"
        ? "refunded"
        : server.status === "mismatch"
          ? "mismatch"
          : "pending_confirmation";
  const updated = {
    ...record,
    status,
    updatedAt: new Date().toISOString(),
    gatewayPaymentId: server.paymentId || record.gatewayPaymentId,
    gatewayMethod: server.method || record.gatewayMethod,
    failReason: status === "failed" ? server.failReason || "Razorpay reports that the payment failed." : record.failReason,
  };
  commit({ ...state, payments: [updated, ...state.payments.filter((payment) => payment.id !== id)] });
  return updated;
}

