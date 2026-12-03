import { useEffect, useState, type FormEvent } from "react";
import BottomNav, { type NavId } from "../../components/BottomNav";
import { markOf } from "../../data/services";
import { fetchAudit, downloadAuditCsv, type AuditEntry } from "../../lib/auth";
import { ServiceHeader } from "../services/shared";

function formatAuditDetails(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed);
      if (entries.length > 0 && entries.every(([, v]) => typeof v !== "object" || v === null)) {
        return entries.map(([k, v]) => `${k}: ${String(v)}`).join(" · ");
      }
      return JSON.stringify(parsed, null, 2);
    }
  } catch {
    // raw text fallback
  }
  return raw;
}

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
    <div className="screen screen--subs screen--page screen--audit">
      <ServiceHeader title="Audit log" sub="Append-only company activity" onBack={onBack} />
      <main className="cat-body subs-body page-body">
        <form className="audit-filters" onSubmit={filter}>
          <label className="audit-field">
            <span className="field-label">From</span>
            <input type="date" className="audit-input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="audit-field">
            <span className="field-label">To</span>
            <input type="date" className="audit-input" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label className="audit-field audit-field--wide">
            <span className="field-label">Action</span>
            <select className="audit-input" value={action} onChange={(e) => setAction(e.target.value)}>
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
          <div className="audit-actions">
            <button type="submit" className="btn btn--primary" disabled={loading}>Filter</button>
            {(from || to || action) && (
              <button
                type="button"
                className="btn btn--outline"
                disabled={loading}
                onClick={() => {
                  setFrom("");
                  setTo("");
                  setAction("");
                  void load({});
                }}
              >
                Reset
              </button>
            )}
            <button type="button" className="btn btn--outline" onClick={() => void exportCsv()}>Export CSV</button>
          </div>
        </form>

        <div className="audit-meta-bar">
          <span>{loading ? "Loading audit events…" : `${records.length} audit ${records.length === 1 ? "event" : "events"}`}</span>
          <span>Append-only · Tamper-evident</span>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="cat-empty" role="status">Loading audit events…</p> :
          records.length === 0 ? <p className="cat-empty">No audit events match these filters.</p> : (
            <ol className="audit-list">
              {records.map((entry, index) => {
                const title = entry.action.replace(/[._]/g, " ");
                const actor = entry.actor_email || "System";
                return (
                  <li key={`${entry.created_at}-${entry.action}-${index}`} className="audit-card">
                    <span className="mark">{markOf(actor)}</span>
                    <div className="audit-card__body">
                      <div className="audit-card__top">
                        <strong className="audit-card__title">{title}</strong>
                        <span className="audit-card__time">{new Date(entry.created_at).toLocaleString()}</span>
                      </div>
                      <div className="audit-card__sub">
                        <span className="audit-badge">{actor}</span>
                        <span className="audit-badge audit-badge--soft">
                          {entry.entity_type}{entry.entity_id ? ` #${entry.entity_id}` : ""}
                        </span>
                      </div>
                      {entry.after_json && <pre className="audit-detail">{formatAuditDetails(entry.after_json)}</pre>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
      </main>
      <BottomNav active="approval" onNavigate={onNavigate} />
    </div>
  );
}
