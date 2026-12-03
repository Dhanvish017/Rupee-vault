import { useState, useEffect, useCallback } from "react";
import {
  downloadAuditLogsCsv,
  fetchAuditLogs,
  fetchOrganizations,
  type AuditLogRecord,
  type OrganizationRecord,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

export default function AdminAudit() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedOrg, setSelectedOrg] = useState("");
  const [selectedAction, setSelectedAction] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logsRes, orgsRes] = await Promise.all([
        fetchAuditLogs({
          search: search.trim() || undefined,
          companyId: selectedOrg || undefined,
          action: selectedAction || undefined,
          limit: 100,
        }),
        fetchOrganizations({ limit: 100 }),
      ]);
      setLogs(logsRes.logs);
      setOrganizations(orgsRes.organizations);
    } catch (err) {
      // Keep the last successful data; surface the real failure instead.
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, selectedOrg, selectedAction]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExportCsv = async () => {
    setExportError(null);
    try {
      await downloadAuditLogsCsv({ companyId: selectedOrg, action: selectedAction, search: search.trim() });
    } catch (err) {
      setExportError(errorMessage(err));
    }
  };

  return (
    <div className="admin-audit">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Platform-Wide Audit Logs</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--secondary"
          onClick={() => void handleExportCsv()}
        >
          📥 Export Audit Logs (CSV)
        </button>
      </div>

      {error && (
        <LoadError
          label="Unable to load audit logs"
          message={error}
          onRetry={() => void loadData()}
        />
      )}
      {exportError && (
        <LoadError
          label="Audit CSV export failed"
          message={exportError}
          onRetry={() => void handleExportCsv()}
          retryLabel="Try Again"
        />
      )}

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 200px 200px", gap: "1rem" }}>
          <div>
            <input
              type="text"
              className="admin-input"
              placeholder="Search audit trail by action, user, or entity ID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div>
            <select
              className="admin-input"
              value={selectedOrg}
              onChange={(e) => setSelectedOrg(e.target.value)}
            >
              <option value="">All Organizations</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              className="admin-input"
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
            >
              <option value="">All Actions</option>
              <option value="organization.onboarded">Organization Onboarded</option>
              <option value="policy.created">Policy Created</option>
              <option value="payment.paid">Payment Paid</option>
              <option value="payment.create">Payment Created</option>
              <option value="payment.approve">Payment Approved</option>
              <option value="payment.reject">Payment Rejected</option>
              <option value="payroll.run.created">Payroll Run Created</option>
              <option value="api.payout.failed">Payout Failed</option>
            </select>
          </div>
        </div>
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading platform audit log…</div>
        ) : logs.length === 0 && !error ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No audit log entries match your filter.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Timestamp</th>
                  <th style={{ padding: "12px 16px" }}>Action</th>
                  <th style={{ padding: "12px 16px" }}>Organization</th>
                  <th style={{ padding: "12px 16px" }}>Actor / User</th>
                  <th style={{ padding: "12px 16px" }}>Entity</th>
                  <th style={{ padding: "12px 16px" }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  let detailsStr = "";
                  try {
                    const parsed = JSON.parse(log.after_json || "{}");
                    detailsStr = Object.entries(parsed)
                      .filter(([k]) => k !== "tempPasswordHash")
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(", ");
                  } catch {
                    detailsStr = log.after_json || "";
                  }

                  return (
                    <tr key={log.id} style={{ borderBottom: "1px solid #e2e8f0", fontSize: "0.85rem" }}>
                      <td data-label="Timestamp" style={{ padding: "12px 16px", color: "#64748b", whiteSpace: "nowrap" }}>
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td data-label="Action" style={{ padding: "12px 16px" }}>
                        <code style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4, fontWeight: 600, color: "#334155" }}>
                          {log.action}
                        </code>
                      </td>
                      <td data-label="Organization" style={{ padding: "12px 16px", fontWeight: 500 }}>
                        {log.company_name || (log.company_id ? log.company_id.slice(0, 8) + "…" : "Platform Core")}
                      </td>
                      <td data-label="Actor / User" style={{ padding: "12px 16px", color: "#475569" }}>
                        {log.user_email || "Super Admin"}
                      </td>
                      <td data-label="Entity" style={{ padding: "12px 16px", textTransform: "capitalize", color: "#64748b" }}>
                        {log.entity_type} {log.entity_id ? `(${log.entity_id})` : ""}
                      </td>
                      <td
                        data-label="Details"
                        title={detailsStr || undefined}
                        style={{ padding: "12px 16px", color: "#64748b", maxWidth: 340, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {detailsStr || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
