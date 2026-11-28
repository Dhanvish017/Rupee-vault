import { useState, useEffect } from "react";
import { apiRequest, type AuditEntry } from "../../../lib/auth";

export default function AdminPlatformLogs() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState("");

  useEffect(() => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (filterAction) params.action = filterAction;
    apiRequest<{ records: AuditEntry[] }>(`/api/audit?${new URLSearchParams(params)}`)
      .then(({ records }) => setLogs(records || []))
      .catch(() => setLogs([]))
      .finally(() => setLoading(false));
  }, [filterAction]);

  const actionTypes = [...new Set(logs.map((l) => l.action))].sort();

  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <div>
          <h1>Platform Logs</h1>
          <p>Live audit trail and security activity logs</p>
        </div>
      </div>

      <div className="admin-page__toolbar">
        <div className="admin-filter-tabs">
          <button
            type="button"
            className={`admin-filter-tab ${filterAction === "" ? "admin-filter-tab--active" : ""}`}
            onClick={() => setFilterAction("")}
          >
            All Logs
          </button>
          {actionTypes.slice(0, 8).map((action) => (
            <button
              key={action}
              type="button"
              className={`admin-filter-tab ${filterAction === action ? "admin-filter-tab--active" : ""}`}
              onClick={() => setFilterAction(action)}
            >
              {action.replace(/[._]/g, " ")}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="admin-loading">Loading platform logs…</div>
      ) : (
        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>IP Address</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log, i) => (
                <tr key={i}>
                  <td data-label="Timestamp">{new Date(log.created_at).toLocaleString("en-IN")}</td>
                  <td data-label="Actor">{log.actor_email || "System"}</td>
                  <td data-label="Action"><span className="admin-log-action">{log.action}</span></td>
                  <td data-label="Entity">{log.entity_type}{log.entity_id ? ` #${log.entity_id.slice(0, 8)}` : ""}</td>
                  <td data-label="IP Address">{log.ip || "—"}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="admin-table__empty">No logs recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
