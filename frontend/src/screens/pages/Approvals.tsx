import { useEffect, useState } from "react";
import BottomNav, { type NavId } from "../../components/BottomNav";
import { fmtDate, inr } from "../../data/subscriptions";
import { APPROVAL_THRESHOLD_PAISE, useLedger } from "../../lib/ledger";
import { fetchPaymentRequests } from "../../lib/auth";
import { goTo } from "../../lib/nav";
import type { PaymentRecord } from "../../lib/ledger";
import { PendingApprovals, STATUS_LABEL, ServiceHeader } from "../services/shared";

export default function Approvals({ onBack, onNavigate }: { onBack: () => void; onNavigate: (id: NavId) => void }) {
  const { payments } = useLedger();
  const [queue, setQueue] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = async () => {
    setLoading(true);
    try {
      const [waiting, approved] = await Promise.all([
        fetchPaymentRequests("waiting_approval"),
        fetchPaymentRequests("approved"),
      ]);
      setQueue([...waiting.records, ...approved.records]);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void reload(); }, []);
  const decided = payments.filter((p) => p.approvalNeeded && p.status !== "waiting_approval").slice(0, 10);

  return (
    <div className="screen screen--subs screen--page">
      <ServiceHeader title="Approval" sub="Review payments before Razorpay is charged" onBack={onBack} />
      <main className="cat-body subs-body page-body">
        <button type="button" className="btn btn--outline" onClick={() => goTo("audit")}>View audit log</button>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="cat-empty" role="status">Loading approval queue…</p> : queue.length === 0 ? (
          <p className="cat-empty">Nothing is waiting for approval.</p>
        ) : (
          <PendingApprovals payments={queue} onChanged={(updated) => {
            setQueue((current) => updated.status === "waiting_approval" || updated.status === "approved"
              ? [updated, ...current.filter((p) => p.id !== updated.id)]
              : current.filter((p) => p.id !== updated.id));
          }} />
        )}
        <p className="subs-note">Company approval rules determine which payments need approval (default threshold: {inr(APPROVAL_THRESHOLD_PAISE)}).</p>
        {decided.length > 0 && (
          <>
            <h2 className="subs-h">Recently decided</h2>
            <ul className="subs-list">
              {decided.map((p) => (
                <li key={p.id} className="subs-active">
                  <span className="mark">{p.payeeMark}</span>
                  <div className="subs-active__text">
                    <p className="subs-row__name">{p.payeeName}</p>
                    <p className="subs-row__sub">{p.title} · {fmtDate(p.updatedAt)}</p>
                  </div>
                  <div className="recent__right">
                    <strong>{inr(p.totalPaise)}</strong>
                    <span className={`pill pill--${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <BottomNav active="approval" onNavigate={onNavigate} />
    </div>
  );
}
