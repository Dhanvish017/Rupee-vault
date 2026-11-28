import { useState } from "react";
import StatusBar from "../../components/StatusBar";
import { BellIcon, CheckIcon, CloseIcon } from "../../components/Icons";
import { fmtDate, inr } from "../../data/subscriptions";
import { METHOD_LABEL, refreshPaymentRecord, useLedger, type PaymentRecord } from "../../lib/ledger";
import { Timeline } from "./shared";

interface Props {
  record: PaymentRecord;
  duplicate: boolean;
  onRetry: () => void;
  onDone: () => void;
  doneLabel?: string;
}

export default function ResultScreen({ record, duplicate, onRetry, onDone, doneLabel = "Done" }: Props) {
  // read the live record so approving elsewhere is reflected; fall back to the one passed in
  const live = useLedger().payments.find((p) => p.id === record.id) ?? record;
  const waiting = live.status === "waiting_approval";
  const ok = live.status === "success";
  const pending = live.status === "pending_confirmation";
  const needsReview = live.status === "mismatch";
  const refunded = live.status === "refunded";
  const legacy = live.status === "legacy_unverified";
  const failed = !ok && !waiting && !pending && !needsReview && !refunded && !legacy;
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  const title = pending ? "Payment confirmation pending"
    : needsReview ? "Payment needs review"
      : refunded ? "Payment refunded"
        : legacy ? "Imported history — unverified"
        : duplicate ? waiting ? "Already submitted" : "Already paid"
          : ok ? "Payment successful" : waiting ? "Sent for approval" : "Payment failed";
  const sub = duplicate
    ? pending || needsReview
      ? "Do not retry this payment. Check its status or contact support before taking further action."
      : refunded
        ? "This payment was already refunded; no second payment was started."
        : "This bill / invoice was already paid or is awaiting approval - nothing was charged again."
    : ok ? `Paid to ${live.payeeName}`
    : waiting ? "A second person must approve before payment is taken."
    : pending ? "The payment may have reached Razorpay, but settlement is not confirmed yet. Do not retry."
    : needsReview ? "The payment details do not match the order. Contact support before paying again."
    : refunded ? "Razorpay reports this payment was refunded."
    : legacy ? "This record came from older browser storage and has not been verified with Razorpay. Check your Razorpay dashboard; it is not proof of payment."
    : live.failReason ?? "Something went wrong. You have not been charged.";
  const refresh = async () => {
    setChecking(true);
    setCheckMessage(null);
    try {
      const updated = await refreshPaymentRecord(live.id);
      setCheckMessage(updated.status === "success" ? "Payment confirmed."
        : updated.status === "failed" ? "Razorpay reports that the payment failed."
          : updated.status === "refunded" ? "Razorpay reports that this payment was refunded."
            : "Still awaiting confirmation. Do not retry yet.");
    } catch (e) {
      setCheckMessage((e as Error).message);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className={`screen screen--subs screen--result ${failed ? "screen--failed" : ""} ${waiting ? "screen--waiting" : ""}`}>
      <div className="result-top">
        <StatusBar light />
        <div className="result-badge" aria-hidden="true">
          {pending ? <BellIcon size={30} /> : failed || needsReview || refunded || legacy ? <CloseIcon size={34} strokeWidth={3} /> : <CheckIcon size={34} strokeWidth={3} />}
        </div>
        <h1 className="result-title">{title}</h1>
        <p className="result-amt">{inr(live.totalPaise)}</p>
        <p className="result-sub">{sub}</p>
      </div>

      <main className="cat-body subs-body">
        <section className="receipt" aria-label="Receipt">
          <dl>
            <div><dt>{ok || refunded ? "Paid to" : "Payee"}</dt><dd>{live.payeeName}</dd></div>
            <div><dt>For</dt><dd>{live.title}</dd></div>
            {live.meta.map((m) => (
              <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>
            ))}
            <div><dt>Paid via</dt><dd>{METHOD_LABEL[live.methodId]}{live.gatewayMethod ? ` · ${live.gatewayMethod.toUpperCase()}` : ""} · {live.rail}</dd></div>
            <div><dt>Date</dt><dd>{fmtDate(live.updatedAt)}</dd></div>
            <div><dt>Transaction ID</dt><dd className="mono">{live.txnId}</dd></div>
            {live.gatewayPaymentId && <div><dt>Razorpay payment ID</dt><dd className="mono">{live.gatewayPaymentId}</dd></div>}
            {live.gatewayMode === "test" && <div><dt>Mode</dt><dd>Test (no real money)</dd></div>}
          </dl>
        </section>

        <h2 className="subs-h">Status</h2>
        <section className="receipt"><Timeline p={live} /></section>

        <div className="result-actions">
          {(pending || needsReview) && (
            <button type="button" className="btn btn--outline" onClick={() => void refresh()} disabled={checking}>
              {checking ? "Checking…" : "Refresh status"}
            </button>
          )}
          {failed && !duplicate && (
            <button type="button" className="btn btn--primary" onClick={onRetry}>Try again</button>
          )}
          <button type="button" className={`btn ${failed ? "btn--outline" : "btn--primary"}`} onClick={onDone}>
            {failed || pending || needsReview || refunded ? "Back" : doneLabel}
          </button>
          {checkMessage && <p className="callout" role="status">{checkMessage}</p>}
        </div>
      </main>
    </div>
  );
}
