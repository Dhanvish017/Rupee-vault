import { useState } from "react";
import StatusBar from "../../components/StatusBar";
import { BellIcon, CheckIcon, CloseIcon, RepeatIcon } from "../../components/Icons";
import { addPeriod, fmtDate, inr, type Plan, type Provider, type Quote } from "../../data/subscriptions";
import { refreshServerPaymentStatus } from "../../lib/razorpay";
import type { PayOutcome } from "./SubPay";

interface Props {
  provider: Provider;
  plan: Plan;
  quote: Quote;
  outcome: PayOutcome;
  onRetry: () => void;
  onDone: () => void;
  onResolve: (outcome: PayOutcome) => void;
}

export default function SubResult({ provider, plan, quote, outcome, onRetry, onDone, onResolve }: Props) {
  const ok = outcome.status === "success";
  const waiting = outcome.status === "waiting_approval";
  const pending = outcome.status === "pending_confirmation";
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const now = new Date();
  const next = addPeriod(now, quote.cycle);
  const remindOn = new Date(next);
  remindOn.setDate(remindOn.getDate() - outcome.reminderDays);

  return (
    <div className={`screen screen--subs screen--result ${ok || waiting || pending ? "" : "screen--failed"}`}>
      <div className="result-top">
        <StatusBar light />
        <div className="result-badge" aria-hidden="true">
          {ok ? <CheckIcon size={34} strokeWidth={3} /> : waiting || pending ? <BellIcon size={30} /> : <CloseIcon size={34} strokeWidth={3} />}
        </div>
        <h1 className="result-title">{ok ? "Payment successful" : waiting ? "Approval requested" : pending ? "Payment confirmation pending" : "Payment failed"}</h1>
        <p className="result-amt">{inr(quote.totalPaise)}</p>
        <p className="result-sub">
          {ok ? `${provider.name} ${plan.name} activated` : waiting ? "A company approver must approve this payment before checkout opens." : pending ? "The payment may have reached Razorpay, but settlement is not confirmed. Do not retry." : outcome.failReason ?? "Something went wrong. You have not been charged."}
        </p>
      </div>

      <main className="cat-body subs-body">
        {ok && (
          <>
            <section className="receipt" aria-label="Receipt">
              <dl>
                <div><dt>Paid to</dt><dd>{provider.name}</dd></div>
                <div><dt>Plan</dt><dd>{plan.name}{quote.seats > 1 ? ` × ${quote.seats}` : ""} · {quote.cycle}</dd></div>
                <div><dt>Paid via</dt><dd>{outcome.methodLabel}</dd></div>
                <div><dt>Date</dt><dd>{fmtDate(now)}</dd></div>
                <div><dt>Transaction ID</dt><dd className="mono">{outcome.txnId}</dd></div>
              </dl>
            </section>

            <ul className="notes">
              <li className={outcome.autopay ? "notes--on" : ""}>
                <RepeatIcon size={18} />
                <span>
                  {outcome.autopay
                    ? `AutoPay is on. ${inr(quote.totalPaise)} will be debited on ${fmtDate(next)}. We’ll alert you 24 hrs before.`
                    : `AutoPay is off. Renew manually by ${fmtDate(next)}.`}
                </span>
              </li>
              <li className={outcome.reminderDays ? "notes--on" : ""}>
                <BellIcon size={18} />
                <span>
                  {outcome.reminderDays
                    ? `Reminder set for ${fmtDate(remindOn)} (${outcome.reminderDays} days before).`
                    : "No renewal reminder set."}
                </span>
              </li>
            </ul>
          </>
        )}

        <div className="result-actions">
          {pending && (
            <button type="button" className="btn btn--outline" disabled={checking} onClick={() => {
              if (!outcome.gatewayOrderId) {
                setCheckMessage("The payment order reference is missing. Contact support before retrying.");
                return;
              }
              setChecking(true);
              setCheckMessage(null);
              void refreshServerPaymentStatus(outcome.gatewayOrderId)
                .then((status) => {
                  if (status.status === "paid" && status.confirmed) {
                    onResolve({
                      ...outcome,
                      status: "success",
                      gatewayPaymentId: status.paymentId || outcome.gatewayPaymentId,
                      gatewayMethod: status.method || outcome.gatewayMethod,
                    });
                    return;
                  }
                  if (status.status === "failed") {
                    onResolve({ ...outcome, status: "failed", failReason: status.failReason || "Razorpay reports that the payment failed." });
                    return;
                  }
                  setCheckMessage("Still awaiting confirmation. Do not retry this payment.");
                })
                .catch((e: Error) => setCheckMessage(e.message))
                .finally(() => setChecking(false));
            }}>
              {checking ? "Checking…" : "Refresh status"}
            </button>
          )}
          {!ok && !waiting && (
            !pending && <button type="button" className="btn btn--primary" onClick={onRetry}>
              Try again
            </button>
          )}
          <button type="button" className={`btn ${ok ? "btn--primary" : "btn--outline"}`} onClick={onDone}>
            {ok ? "Done" : "Back to subscriptions"}
          </button>
          {checkMessage && <p className="callout" role="status">{checkMessage}</p>}
        </div>
      </main>
    </div>
  );
}
