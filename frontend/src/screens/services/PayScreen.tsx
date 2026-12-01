import { useEffect, useState } from "react";
import StatusBar from "../../components/StatusBar";
import { ChevronLeftIcon, ShieldSmallIcon } from "../../components/Icons";
import { inr } from "../../data/subscriptions";
import { APPROVAL_THRESHOLD_PAISE, needsApproval, submitPayment, type PaymentRecord, type PaymentRequest } from "../../lib/ledger";
import { useGateway } from "../../lib/gateway";
import { fetchApprovalRules, type ApprovalRules } from "../../lib/auth";
import { goTo } from "../../lib/nav";
import ResultScreen from "./ResultScreen";

interface Props {
  request: PaymentRequest;
  onBack: () => void;
  onDone: (record: PaymentRecord, duplicate: boolean) => void;
}

type PaymentWay = {
  id: "upi" | "card" | "netbanking" | "wallet" | "erupee";
  label: string;
  gateway: "razorpay" | "erupee";
  enabled: boolean;
};

const WAYS: PaymentWay[] = [
  { id: "upi", label: "UPI", gateway: "razorpay", enabled: true },
  { id: "card", label: "Cards", gateway: "razorpay", enabled: true },
  { id: "netbanking", label: "Net banking", gateway: "razorpay", enabled: true },
  { id: "wallet", label: "Wallets", gateway: "razorpay", enabled: true },
  { id: "erupee", label: "eRupee", gateway: "erupee", enabled: false },
];

/** One payment screen for every service. Currently powered by Razorpay Checkout; other gateways coming soon. */
export default function PayScreen({ request: r, onBack, onDone }: Props) {
  const { cfg, loading, error } = useGateway();
  const [rules, setRules] = useState<ApprovalRules | null>(null);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [selectedWay, setSelectedWay] = useState<"upi" | "card" | "netbanking" | "wallet">("upi");
  useEffect(() => {
    void fetchApprovalRules()
      .then(setRules)
      .catch((e: Error) => setRulesError(e.message));
  }, []);
  const approval = rules ? needsApproval(r, rules) : false;
  const [phase, setPhase] = useState<"idle" | "processing">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [showBreakup, setShowBreakup] = useState(r.lines.length > 1);
  const ready = !!cfg?.configured;
  const liveLocked = cfg?.mode === "live" && cfg.livePaymentsEnabled !== true;

  const pay = async () => {
    setMsg(null);
    setPhase("processing");
    const res = await submitPayment(r, selectedWay);
    setPhase("idle");
    if (res.record) onDone(res.record, res.duplicate);
    else if (res.dismissed) setMsg("Payment window closed - you have not been charged.");
  };

  const cta = approval ? "Submit for approval" : `Pay ${inr(r.totalPaise)}`;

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
          <span className="mark mark--lg">{r.payeeMark}</span>
          <p className="pay-merchant__to">Paying {r.payeeName}</p>
          <p className="pay-merchant__plan">{r.title}</p>
          <p className="pay-merchant__amt">{inr(r.totalPaise)}</p>
          {r.lines.length > 0 && (
            <button type="button" className="link-btn" onClick={() => setShowBreakup((v) => !v)} aria-expanded={showBreakup}>
              {showBreakup ? "Hide" : "View"} price details
            </button>
          )}
          {showBreakup && (
            <dl className="breakup">
              {r.lines.map((l) => (
                <div key={l.label}>
                  <dt>{l.label}</dt>
                  <dd>{l.minus ? "- " : ""}{inr(l.paise)}</dd>
                </div>
              ))}
              <div className="breakup__total"><dt>Total payable</dt><dd>{inr(r.totalPaise)}</dd></div>
            </dl>
          )}
        </section>

        <h2 className="subs-h">Pay using</h2>
        <section className="rzp-card" aria-label="Razorpay">
          <div className="rzp-card__top">
            <span className="method__icon"><ShieldSmallIcon size={22} /></span>
            <span className="method__text">
              <span className="method__label">Razorpay secure checkout</span>
              <span className="method__sub">{approval ? "Opens after approval" : "Opens in a secure popup"}</span>
            </span>
            {ready && <span className={`pill ${cfg?.mode === "live" ? "pill--success" : "pill--waiting_approval"}`}>{cfg?.mode === "live" ? "Live" : "Test mode"}</span>}
          </div>
          <div
            role="group"
            aria-label="Payment methods"
            style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}
          >
            {WAYS.map((w) => {
              const isSelected = w.enabled && selectedWay === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={!w.enabled}
                  onClick={() => {
                    if (w.enabled && w.id !== "erupee") {
                      setSelectedWay(w.id);
                    }
                  }}
                  title={w.enabled ? `Pay via Razorpay (${w.label})` : "eRupee gateway will be enabled soon"}
                  style={{
                    border: isSelected ? "1.5px solid #4f46e5" : "1px solid #c7d2fe",
                    background: !w.enabled ? "#f1f5f9" : isSelected ? "#4f46e5" : "#eef2ff",
                    color: !w.enabled ? "#64748b" : isSelected ? "#ffffff" : "#4338ca",
                    padding: "8px 14px",
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: w.enabled ? "pointer" : "not-allowed",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    opacity: w.enabled ? 1 : 0.78,
                  }}
                >
                  <span>{w.label}</span>
                  {!w.enabled && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        background: "#e2e8f0",
                        color: "#475569",
                        padding: "1px 6px",
                        borderRadius: 999,
                      }}
                    >
                      Coming soon
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 11.5, color: "#64748b" }}>
            Razorpay is active for UPI, Cards, Net banking &amp; Wallets. eRupee and other gateways will be enabled soon.
          </p>
          {!ready && !loading && (
            <div className="callout callout--warn">
              <span>
                <strong>{error ? "Payment server not reachable." : "Razorpay is not connected."}</strong>{" "}
                {error ?? "Add your Razorpay keys to start accepting payments."}
              </span>
              {!error && <button type="button" className="btn btn--outline" onClick={() => goTo("settings")}>Gateway settings</button>}
            </div>
          )}
          {liveLocked && (
            <p className="callout callout--warn" role="status">
              Live payment creation is locked. Complete test-mode verification before enabling it on the server.
            </p>
          )}
          {!rules && !rulesError && <p className="callout" role="status">Loading company approval rules…</p>}
          {rulesError && <p className="form-error" role="alert">Could not load approval rules: {rulesError}</p>}
        </section>

        {approval && (
          <p className="callout">
            <strong>Approval needed.</strong>{" "}
            {r.approvalRequired
              ? "This type of payment always needs a second approver (maker-checker)."
              : `Payments above ${inr(APPROVAL_THRESHOLD_PAISE)} need a second approver (maker-checker).`}{" "}
            Razorpay opens only after approval.
          </p>
        )}
        {ready && cfg?.mode === "test" && !approval && (
          <p className="subs-note">
            Test mode: no real money moves. Use card 4111 1111 1111 1111 (any future expiry, any CVV) or UPI id success@razorpay.
          </p>
        )}
        {msg && <p className="callout" role="status">{msg}</p>}
      </main>

      <div className="pay-bar">
        <div className="pay-bar__total">
          <span>{approval ? "Needs approval" : "Total"}</span>
          <strong>{inr(r.totalPaise)}</strong>
        </div>
        <button type="button" className="btn btn--primary pay-bar__btn" onClick={pay} disabled={!ready || !rules || liveLocked || phase === "processing"}>
          {phase === "processing" ? "Opening…" : liveLocked ? "Live payments locked" : cta}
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

/** Pay -> result, as one unit. Flows render this once they have built a PaymentRequest. */
export function PaymentStep({
  request,
  onBack,
  onFinish,
  doneLabel,
}: {
  request: PaymentRequest;
  onBack: () => void;
  onFinish: () => void;
  doneLabel?: string;
}) {
  const [res, setRes] = useState<{ record: PaymentRecord; duplicate: boolean } | null>(null);
  if (res) {
    return (
      <ResultScreen
        record={res.record}
        duplicate={res.duplicate}
        onRetry={() => setRes(null)}
        onDone={onFinish}
        doneLabel={doneLabel}
      />
    );
  }
  return (
    <PayScreen request={request} onBack={onBack} onDone={(record, duplicate) => setRes({ record, duplicate })} />
  );
}
