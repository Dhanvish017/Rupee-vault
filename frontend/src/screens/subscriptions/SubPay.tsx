import { useState } from "react";
import StatusBar from "../../components/StatusBar";
import Switch from "../../components/Switch";
import { BellIcon, ChevronLeftIcon, ShieldSmallIcon } from "../../components/Icons";
import { inr, type Plan, type Provider, type Quote } from "../../data/subscriptions";
import { loadProfile } from "../../data/companyProfile";
import { useGateway } from "../../lib/gateway";
import { goTo } from "../../lib/nav";
import { payWithRazorpay } from "../../lib/razorpay";
import { createPaymentRequest } from "../../lib/auth";

export interface PayOutcome {
  status: "success" | "failed" | "waiting_approval" | "pending_confirmation";
  txnId: string;
  methodLabel: string;
  autopay: boolean;
  reminderDays: number;
  failReason?: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  gatewayMethod?: string;
  gatewayMode?: "test" | "live";
}

const REMINDER_DAYS = 3;
const WAYS = ["UPI", "Cards", "Net banking", "Wallets"];

interface Props {
  serviceId: "software" | "cloud";
  provider: Provider;
  plan: Plan;
  quote: Quote;
  onBack: () => void;
  onOutcome: (o: PayOutcome) => void;
}

export default function SubPay({ serviceId, provider, plan, quote, onBack, onOutcome }: Props) {
  const { cfg, loading, error } = useGateway();
  const ready = !!cfg?.configured;
  const liveLocked = cfg?.mode === "live" && cfg.livePaymentsEnabled !== true;
  const [remind, setRemind] = useState(true);
  const [phase, setPhase] = useState<"idle" | "processing">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [showBreakup, setShowBreakup] = useState(false);

  const pay = async () => {
    setMsg(null);
    setPhase("processing");
    const txnId = "ERP" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1e3);
    const company = loadProfile();
    const base = { txnId, methodLabel: "Razorpay", autopay: false, reminderDays: remind ? REMINDER_DAYS : 0 };
    try {
      const request = await createPaymentRequest({
        id: txnId,
        serviceId,
        serviceLabel: "Subscriptions",
        payeeName: provider.name,
        payeeMark: provider.mark,
        title: `${plan.name} · ${quote.cycle}`,
        lines: [
          { label: "Plan price", paise: quote.basePaise },
          { label: "GST", paise: quote.gstPaise },
        ],
        totalPaise: quote.totalPaise,
        rail: "Subscription",
        meta: [{ label: "Seats", value: String(quote.seats) }],
        ref: `${provider.id}:${plan.id}:${quote.cycle}:${quote.seats}:${new Date().toISOString().slice(0, 7)}`,
      });
      const paymentBase = { ...base, txnId: request.record.txnId || request.record.id };
      if (request.record.status === "waiting_approval") {
        setPhase("idle");
        return onOutcome({ ...paymentBase, status: "waiting_approval", failReason: "Submitted for company approval." });
      }
      const r = await payWithRazorpay({
        paymentId: request.record.id,
        paymentRequestId: request.record.id,
        amountPaise: quote.totalPaise,
        serviceLabel: "Subscriptions",
        payee: provider.name,
        title: `${plan.name} · ${quote.cycle}`,
        ref: request.record.ref,
        companyName: company.companyName,
        prefill: { name: company.companyName, email: company.email, contact: company.phone },
      });
      setPhase("idle");
      if (r.status === "dismissed") return setMsg("Payment window closed - you have not been charged.");
      if (r.status === "pending") {
        return onOutcome({
          ...paymentBase,
          status: "pending_confirmation",
          failReason: r.reason,
          gatewayOrderId: r.orderId,
          gatewayPaymentId: r.paymentId,
          gatewayMode: r.mode,
        });
      }
      if (r.status === "failed") return onOutcome({ ...paymentBase, status: "failed", failReason: r.reason, gatewayOrderId: r.orderId });
      onOutcome({ ...paymentBase, status: "success", gatewayOrderId: r.orderId, gatewayPaymentId: r.paymentId, gatewayMethod: r.method, gatewayMode: r.mode });
    } catch (e) {
      setPhase("idle");
      setMsg((e as Error).message);
    }
  };

  return (
    <div className="screen screen--subs screen--pay screen--has-bar">
      <header className="cat-header pay-head">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
            <ChevronLeftIcon size={22} />
          </button>
          <h1 className="cat-title">Payment</h1>
        </div>
      </header>

      <main className="cat-body subs-body pay-body">
        <section className="pay-merchant">
          <span className="mark mark--lg">{provider.mark}</span>
          <p className="pay-merchant__to">Paying {provider.name}</p>
          <p className="pay-merchant__plan">
            {plan.name}
            {quote.seats > 1 ? ` × ${quote.seats} seats` : ""} · billed {quote.cycle}
          </p>
          <p className="pay-merchant__amt">{inr(quote.totalPaise)}</p>
          <button type="button" className="link-btn" onClick={() => setShowBreakup((v) => !v)} aria-expanded={showBreakup}>
            {showBreakup ? "Hide" : "View"} price details
          </button>
          {showBreakup && (
            <dl className="breakup">
              <div><dt>Plan price</dt><dd>{inr(quote.basePaise)}</dd></div>
              <div><dt>GST (18%)</dt><dd>{inr(quote.gstPaise)}</dd></div>
              <div className="breakup__total"><dt>Total</dt><dd>{inr(quote.totalPaise)}</dd></div>
            </dl>
          )}
        </section>

        <h2 className="subs-h">Pay using</h2>
        <section className="rzp-card" aria-label="Razorpay">
          <div className="rzp-card__top">
            <span className="method__icon"><ShieldSmallIcon size={22} /></span>
            <span className="method__text">
              <span className="method__label">Razorpay secure checkout</span>
              <span className="method__sub">Opens in a secure popup</span>
            </span>
            {ready && <span className={`pill ${cfg?.mode === "live" ? "pill--success" : "pill--waiting_approval"}`}>{cfg?.mode === "live" ? "Live" : "Test mode"}</span>}
          </div>
          <ul className="chips">{WAYS.map((w) => <li key={w}>{w}</li>)}</ul>
          {!ready && !loading && (
            <div className="callout callout--warn">
              <span>
                <strong>{error ? "Payment server not reachable." : "Razorpay is not connected."}</strong> {error ?? "Add your Razorpay keys to start accepting payments."}
              </span>
              {!error && <button type="button" className="btn btn--outline" onClick={() => goTo("settings")}>Gateway settings</button>}
            </div>
          )}
          {liveLocked && (
            <p className="callout callout--warn" role="status">
              Live payment creation is locked. Complete test-mode verification before enabling it on the server.
            </p>
          )}
        </section>

        <section className="autopay" aria-label="Reminder">
          <div className="autopay__row autopay__row--reminder">
            <span className="autopay__icon autopay__icon--soft"><BellIcon size={18} /></span>
            <div className="autopay__text">
              <p className="autopay__title">Renewal reminder</p>
              <p className="autopay__sub">{REMINDER_DAYS} days before renewal, on by default.</p>
            </div>
            <Switch checked={remind} onChange={setRemind} label="Renewal reminder" />
          </div>
        </section>
        <p className="subs-note">Each renewal is paid manually through Razorpay. Automatic debit needs Razorpay Subscriptions and is not enabled yet.</p>
        {msg && <p className="callout" role="status">{msg}</p>}
      </main>

      <div className="pay-bar">
        <div className="pay-bar__total"><span>Total</span><strong>{inr(quote.totalPaise)}</strong></div>
        <button type="button" className="btn btn--primary pay-bar__btn" onClick={pay} disabled={!ready || liveLocked || phase === "processing"}>
          {phase === "processing" ? "Opening…" : liveLocked ? "Live payments locked" : `Pay ${inr(quote.totalPaise)}`}
        </button>
      </div>

      {phase === "processing" && (
        <div className="overlay overlay--center" role="status" aria-live="polite">
          <div className="spinner" />
          <p>Waiting for Razorpay…</p>
          <small>Complete the payment in the popup. Don’t close this tab.</small>
        </div>
      )}
    </div>
  );
}
