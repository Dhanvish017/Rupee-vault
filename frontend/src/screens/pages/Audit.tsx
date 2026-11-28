import { useEffect, useState, type FormEvent } from "react";
import BottomNav, { type NavId } from "../../components/BottomNav";
import { fetchAudit, downloadAuditCsv, type AuditEntry } from "../../lib/auth";
import { ServiceHeader } from "../services/shared";

export default function Audit({ onBack, onNavigate }: { onBack: () => void; onNavigate: (id: NavId) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [action, setAction] = useState("");
  const [records, setRecords] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (filters: { from?: string; to?: string; action?: string } = {}) => {
    setLoading(true);
    try {
      setRecords((await fetchAudit(filters)).records);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const filter = (event: FormEvent) => {
    event.preventDefault();
    void load({ from, to, action });
  };

  const exportCsv = async () => {
    try {
      await downloadAuditCsv({ from, to, action });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="screen screen--subs screen--page">
      <ServiceHeader title="Audit log" sub="Append-only company activity" onBack={onBack} />
      <main className="cat-body subs-body page-body">
        <form className="audit-filters" onSubmit={filter}>
          <label className="prof-field">
            <span className="field-label">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="prof-field">
            <span className="field-label">To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="prof-field">
            <span className="field-label">Action</span>
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All actions</option>
              <option value="payment.create">Payment created</option>
              <option value="payment.approve">Payment approved</option>
              <option value="payment.reject">Payment rejected</option>
              <option value="payment.paid">Payment paid</option>
              <option value="payment.refund">Payment refunded</option>
              <option value="approval_rules.update">Approval rules changed</option>
              <option value="razorpay.config_update">Razorpay settings changed</option>
              <option value="user.role_change">Role changed</option>
            </select>
          </label>
          <button type="submit" className="btn btn--primary" disabled={loading}>Filter</button>
          <button type="button" className="btn btn--outline" onClick={() => void exportCsv()}>Export CSV</button>
        </form>

        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="cat-empty" role="status">Loading audit events…</p> :
          records.length === 0 ? <p className="cat-empty">No audit events match these filters.</p> : (
            <ol className="audit-list">
              {records.map((entry, index) => (
                <li key={`${entry.created_at}-${entry.action}-${index}`} className="subs-active">
                  <div className="subs-active__text">
                    <p className="subs-row__name">{entry.action.replace(/\./g, " ")}</p>
                    <p className="subs-row__sub">
                      {entry.actor_email || "System"} · {entry.entity_type}{entry.entity_id ? ` · ${entry.entity_id}` : ""}
                    </p>
                    <p className="subs-row__sub">{new Date(entry.created_at).toLocaleString()}</p>
                    {entry.after_json && <pre className="audit-detail">{entry.after_json}</pre>}
                  </div>
                </li>
              ))}
            </ol>
          )}
      </main>
      <BottomNav active="approval" onNavigate={onNavigate} />
    </div>
  );
}
