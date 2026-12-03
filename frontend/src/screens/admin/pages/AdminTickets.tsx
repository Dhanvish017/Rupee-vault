import { useState, useEffect, useCallback } from "react";
import {
  fetchOrganizations,
  fetchPlatformTickets,
  updatePlatformTicket,
  type OrganizationRecord,
  type SuperAdminTicketRecord,
  type SuperAdminTicketsSummary,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

const EMPTY_SUMMARY: SuperAdminTicketsSummary = {
  total: 0,
  open: 0,
  in_progress: 0,
  resolved: 0,
};

function statusBadgeStyle(status: string): React.CSSProperties {
  if (status === "resolved") {
    return { background: "#ecfdf5", color: "#059669" };
  }
  if (status === "in_progress") {
    return { background: "#eff6ff", color: "#2563eb" };
  }
  return { background: "#fffbeb", color: "#b45309" };
}

function priorityBadgeStyle(priority: string): React.CSSProperties {
  if (priority === "critical") {
    return { background: "#fef2f2", color: "#dc2626" };
  }
  if (priority === "high") {
    return { background: "#fff7ed", color: "#c2410c" };
  }
  if (priority === "low") {
    return { background: "#f1f5f9", color: "#475569" };
  }
  return { background: "#eef2ff", color: "#4f46e5" };
}

function formatStatusLabel(status: string) {
  return String(status || "open")
    .replace(/_/g, " ")
    .toUpperCase();
}

export default function AdminTickets() {
  const [tickets, setTickets] = useState<SuperAdminTicketRecord[]>([]);
  const [summary, setSummary] = useState<SuperAdminTicketsSummary>(EMPTY_SUMMARY);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [selectedOrg, setSelectedOrg] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [selectedPriority, setSelectedPriority] = useState("");

  // Solve / Manage modal state
  const [activeTicket, setActiveTicket] = useState<SuperAdminTicketRecord | null>(null);
  const [draftStatus, setDraftStatus] = useState<"open" | "in_progress" | "resolved">("resolved");
  const [draftNote, setDraftNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ticketsRes, orgsRes] = await Promise.all([
        fetchPlatformTickets({
          search: search.trim() || undefined,
          companyId: selectedOrg || undefined,
          status: selectedStatus || undefined,
          priority: selectedPriority || undefined,
        }),
        fetchOrganizations({ limit: 100 }),
      ]);
      setTickets(ticketsRes.tickets || []);
      setSummary(ticketsRes.summary || EMPTY_SUMMARY);
      setOrganizations(orgsRes.organizations || []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, selectedOrg, selectedStatus, selectedPriority]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openManageModal = (ticket: SuperAdminTicketRecord) => {
    const currentStatus =
      ticket.status === "resolved" || ticket.status === "in_progress"
        ? ticket.status
        : "open";
    setActiveTicket(ticket);
    setDraftStatus(currentStatus === "open" ? "resolved" : currentStatus);
    setDraftNote(ticket.resolution_note || "");
    setSaveError(null);
  };

  const closeModal = () => {
    if (saving) return;
    setActiveTicket(null);
    setSaveError(null);
  };

  const handleSaveTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket) return;

    const trimmedNote = draftNote.trim();
    if (draftStatus === "resolved" && !trimmedNote) {
      setSaveError("Please enter a resolution note explaining how the issue was resolved.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const res = await updatePlatformTicket(activeTicket.ticket_number, {
        status: draftStatus,
        resolution_note: trimmedNote,
      });
      setActiveTicket(null);
      setToast(
        `Ticket ${res.ticket.ticket_number} updated to ${formatStatusLabel(res.ticket.status)}.`
      );
      setTimeout(() => setToast(null), 4000);
      await loadData();
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-tickets">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Support Tickets</h1>
          <p style={{ margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.9rem" }}>
            Review and resolve support tickets raised by organization administrators.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--secondary"
          onClick={() => void loadData()}
          disabled={loading}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {toast && (
        <div
          style={{
            marginBottom: "1rem",
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            fontSize: "0.875rem",
            fontWeight: 500,
          }}
        >
          {toast}
        </div>
      )}

      {error && (
        <LoadError
          label="Unable to load support tickets"
          message={error}
          onRetry={() => void loadData()}
        />
      )}

      {/* Dynamic Summary Metrics */}
      <div className="admin-kpi-grid" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__label">Total Tickets</div>
          <div className="admin-kpi-card__value">{summary.total}</div>
          <div className="admin-kpi-card__sub">Across all organizations</div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__label">Open</div>
          <div className="admin-kpi-card__value" style={{ color: "#b45309" }}>
            {summary.open}
          </div>
          <div className="admin-kpi-card__sub">Awaiting triage</div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__label">In Progress</div>
          <div className="admin-kpi-card__value" style={{ color: "#2563eb" }}>
            {summary.in_progress}
          </div>
          <div className="admin-kpi-card__sub">Currently being investigated</div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__label">Resolved</div>
          <div className="admin-kpi-card__value" style={{ color: "#059669" }}>
            {summary.resolved}
          </div>
          <div className="admin-kpi-card__sub">Closed with resolution</div>
        </div>
      </div>

      {/* Filters */}
      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 190px 160px 160px",
            gap: "0.85rem",
          }}
        >
          <input
            type="text"
            className="admin-input"
            placeholder="Search by ticket #, organization, subject, or requester email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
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
          <select
            className="admin-input"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
          </select>
          <select
            className="admin-input"
            value={selectedPriority}
            onChange={(e) => setSelectedPriority(e.target.value)}
          >
            <option value="">All Priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      {/* Tickets Table */}
      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>
            Loading support tickets…
          </div>
        ) : tickets.length === 0 && !error ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>
            No support tickets match the current filters.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              className="admin-table"
              style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}
            >
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Ticket #</th>
                  <th style={{ padding: "12px 16px" }}>Organization</th>
                  <th style={{ padding: "12px 16px" }}>Subject &amp; Details</th>
                  <th style={{ padding: "12px 16px" }}>Category</th>
                  <th style={{ padding: "12px 16px" }}>Priority</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Raised</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr
                    key={t.ticket_number}
                    style={{ borderBottom: "1px solid #e2e8f0", fontSize: "0.85rem" }}
                  >
                    <td
                      data-label="Ticket #"
                      style={{ padding: "12px 16px", fontWeight: 700, whiteSpace: "nowrap" }}
                    >
                      {t.ticket_number}
                    </td>
                    <td data-label="Organization" style={{ padding: "12px 16px" }}>
                      <div style={{ fontWeight: 600, color: "#0f172a" }}>{t.company_name}</div>
                      {t.user_email && (
                        <div style={{ fontSize: "0.75rem", color: "#64748b" }}>{t.user_email}</div>
                      )}
                    </td>
                    <td
                      data-label="Subject & Details"
                      style={{ padding: "12px 16px", maxWidth: 340 }}
                    >
                      <div style={{ fontWeight: 600, color: "#0f172a" }}>{t.subject}</div>
                      {t.message && (
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "#64748b",
                            marginTop: "2px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={t.message}
                        >
                          {t.message}
                        </div>
                      )}
                      {t.resolution_note && (
                        <div
                          style={{
                            fontSize: "0.76rem",
                            color: "#059669",
                            marginTop: "4px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title={t.resolution_note}
                        >
                          Resolution: {t.resolution_note}
                        </div>
                      )}
                    </td>
                    <td data-label="Category" style={{ padding: "12px 16px", color: "#475569" }}>
                      {t.category}
                    </td>
                    <td data-label="Priority" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          ...priorityBadgeStyle(t.priority),
                          padding: "0.2rem 0.55rem",
                          borderRadius: "4px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          textTransform: "capitalize",
                        }}
                      >
                        {t.priority}
                      </span>
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          ...statusBadgeStyle(t.status),
                          padding: "0.2rem 0.6rem",
                          borderRadius: "4px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatStatusLabel(t.status)}
                      </span>
                    </td>
                    <td
                      data-label="Raised"
                      style={{ padding: "12px 16px", color: "#64748b", whiteSpace: "nowrap" }}
                    >
                      {new Date(t.created_at).toLocaleDateString()}
                    </td>
                    <td data-label="Action" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <button
                        type="button"
                        className={
                          t.status === "resolved"
                            ? "admin-btn admin-btn--secondary"
                            : "admin-btn admin-btn--primary"
                        }
                        style={{ padding: "0.35rem 0.75rem", fontSize: "0.78rem" }}
                        onClick={() => openManageModal(t)}
                      >
                        {t.status === "resolved" ? "View / Edit" : "Solve Issue"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Solve / Manage Ticket Modal */}
      {activeTicket && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
          onClick={closeModal}
        >
          <div
            className="admin-card"
            style={{
              width: "100%",
              maxWidth: "560px",
              padding: "1.5rem",
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.25)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "1rem",
                gap: "1rem",
              }}
            >
              <div>
                <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#4f46e5" }}>
                  {activeTicket.ticket_number} • {activeTicket.company_name}
                </div>
                <h2 style={{ margin: "0.2rem 0 0", fontSize: "1.15rem", color: "#0f172a" }}>
                  {activeTicket.subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                style={{
                  border: "none",
                  background: "transparent",
                  fontSize: "1.25rem",
                  cursor: "pointer",
                  color: "#64748b",
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            <div
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "8px",
                padding: "0.85rem 1rem",
                marginBottom: "1rem",
                fontSize: "0.85rem",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "0.75rem",
                  color: "#475569",
                  marginBottom: "0.5rem",
                  fontSize: "0.78rem",
                }}
              >
                <span>
                  <strong>Requester:</strong> {activeTicket.user_email || "Org Admin"}
                </span>
                <span>
                  <strong>Category:</strong> {activeTicket.category}
                </span>
                <span style={{ textTransform: "capitalize" }}>
                  <strong>Priority:</strong> {activeTicket.priority}
                </span>
              </div>
              <div style={{ color: "#1e293b", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
                {activeTicket.message || "No description provided."}
              </div>
            </div>

            {saveError && (
              <div
                style={{
                  marginBottom: "1rem",
                  padding: "0.65rem 0.85rem",
                  borderRadius: "6px",
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  fontSize: "0.82rem",
                }}
              >
                {saveError}
              </div>
            )}

            <form onSubmit={handleSaveTicket}>
              <div style={{ marginBottom: "1rem" }}>
                <label
                  htmlFor="ticket-status-select"
                  style={{
                    display: "block",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "0.35rem",
                  }}
                >
                  Ticket Status
                </label>
                <select
                  id="ticket-status-select"
                  className="admin-input"
                  value={draftStatus}
                  onChange={(e) =>
                    setDraftStatus(e.target.value as "open" | "in_progress" | "resolved")
                  }
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div style={{ marginBottom: "1.25rem" }}>
                <label
                  htmlFor="ticket-resolution-note"
                  style={{
                    display: "block",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "#334155",
                    marginBottom: "0.35rem",
                  }}
                >
                  Resolution Note {draftStatus === "resolved" ? "*" : "(Optional)"}
                </label>
                <textarea
                  id="ticket-resolution-note"
                  className="admin-input"
                  rows={4}
                  placeholder="Describe the steps taken or resolution sent to the organization admin…"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  style={{ resize: "vertical", minHeight: "96px" }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={saving}
                >
                  {saving
                    ? "Saving…"
                    : draftStatus === "resolved"
                      ? "Mark as Resolved"
                      : "Save Status"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
