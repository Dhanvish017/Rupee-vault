import { useState, useEffect, useCallback } from "react";
import {
  fetchOrganizations,
  fetchOrganizationDetails,
  updateOrganizationStatus,
  type OrganizationRecord,
  type AuditLogRecord,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

interface AdminOrganizationsProps {
  onSelectOnboard: () => void;
}

export default function AdminOrganizations({ onSelectOnboard }: AdminOrganizationsProps) {
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  // Profile Drawer / Modal state
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [orgDetails, setOrgDetails] = useState<{
    ok?: boolean;
    organization: OrganizationRecord;
    admin?: {
      id: string;
      name?: string;
      email: string;
      phone?: string;
      role: string;
      status: string;
      last_login_at?: string;
      created_at: string;
      password?: string;
    } | null;
    users: Array<{ id: string; email: string; role: string; created_at: string; name?: string; phone?: string; status?: string }>;
    subscription?: {
      id: string;
      plan_id: string;
      plan_name: string;
      plan_code?: string;
      status: string;
      start_date: string;
      expiry_date: string;
      grace_period_days: number;
      billing_cycle: string;
      amount_paise: number;
      max_users?: number;
      max_transaction_limit_paise?: number;
      features_json?: string;
      plan_description?: string;
    } | null;
    transactions?: Array<{ id: string; amount_paise: number; status: string; created_at: string }>;
    recentPayments?: Array<{ id: string; amount_paise: number; status: string; created_at: string }>;
    audits?: AuditLogRecord[];
    recentAudits?: AuditLogRecord[];
  } | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Suspension Modal
  const [suspendingOrg, setSuspendingOrg] = useState<OrganizationRecord | null>(null);
  const [suspensionReason, setSuspensionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [showOrgAdminPassword, setShowOrgAdminPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const copyText = (text: string, fieldKey: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldKey);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOrganizations({
        status: statusFilter === "all" ? undefined : statusFilter,
        search: search.trim() || undefined,
        page,
        limit: 15,
      });
      setOrganizations(res.organizations);
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetails = async (id: string) => {
    setSelectedOrgId(id);
    setDetailsError(null);
    setLoadingDetails(true);
    try {
      const data = await fetchOrganizationDetails(id);
      setOrgDetails(data);
    } catch (err) {
      setOrgDetails(null);
      setDetailsError(errorMessage(err));
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleStatusChange = async (id: string, status: string, remarks?: string, reason?: string) => {
    setActionBusy(true);
    setActionError(null);
    try {
      await updateOrganizationStatus(id, status, remarks, reason);
      await loadData();
      if (selectedOrgId === id) {
        await openDetails(id);
      }
      setSuspendingOrg(null);
      setSuspensionReason("");
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setActionBusy(false);
    }
  };

  const statusBadge = (status: string) => {
    const map: Record<string, { bg: string; color: string; label: string }> = {
      active: { bg: "#d1fae5", color: "#065f46", label: "Active" },
      approved: { bg: "#ede9fe", color: "#5b21b6", label: "Approved" },
      under_review: { bg: "#e0f2fe", color: "#0369a1", label: "Under Review" },
      pending: { bg: "#fef3c7", color: "#92400e", label: "Pending" },
      suspended: { bg: "#fee2e2", color: "#991b1b", label: "Suspended" },
      expired: { bg: "#ffedd5", color: "#9a3412", label: "Expired" },
      rejected: { bg: "#f1f5f9", color: "#475569", label: "Rejected" },
    };
    const s = map[status] || { bg: "#f1f5f9", color: "#475569", label: status };
    return (
      <span
        style={{
          background: s.bg,
          color: s.color,
          padding: "3px 10px",
          borderRadius: 12,
          fontSize: "0.8rem",
          fontWeight: 600,
          textTransform: "capitalize",
        }}
      >
        {s.label}
      </span>
    );
  };

  const formatINR = (paise?: number) => {
    if (!paise) return "—";
    const rupees = paise / 100;
    if (rupees >= 10000000) return `₹${(rupees / 10000000).toFixed(2)} Cr`;
    if (rupees >= 100000) return `₹${(rupees / 100000).toFixed(2)} Lakh`;
    return `₹${rupees.toLocaleString("en-IN")}`;
  };

  return (
    <div className="admin-organizations">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Organizations Management</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={onSelectOnboard}
        >
          ➕ Onboard New Organization
        </button>
      </div>

      {error && (
        <LoadError
          label="Unable to load organizations"
          message={error}
          onRetry={() => void loadData()}
        />
      )}
      {actionError && (
        <LoadError
          label="Organization update failed"
          message={actionError}
          onRetry={() => setActionError(null)}
          retryLabel="Dismiss"
        />
      )}

      {/* Filter and Search Bar */}
      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {[
              { id: "all", label: "All Organizations" },
              { id: "active", label: "Active" },
              { id: "suspended", label: "Suspended" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`admin-btn ${statusFilter === tab.id ? "admin-btn--primary" : "admin-btn--secondary"}`}
                style={{ fontSize: "0.85rem", padding: "0.4rem 0.8rem" }}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ minWidth: 260 }}>
            <input
              type="text"
              className="admin-input"
              placeholder="Search by name, CIN, or GSTIN…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
      </div>

      {/* Organizations Table */}
      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading organizations…</div>
        ) : organizations.length === 0 && !error ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>
            No organizations match the selected criteria.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Organization ID</th>
                  <th style={{ padding: "12px 16px" }}>Company Name</th>
                  <th style={{ padding: "12px 16px" }}>CIN & GSTIN</th>
                  <th style={{ padding: "12px 16px" }}>Admin</th>
                  <th style={{ padding: "12px 16px" }}>Plan</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Registered Date</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {organizations.map((org) => (
                  <tr key={org.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Organization ID" style={{ padding: "12px 16px", fontFamily: "monospace", fontSize: "0.85rem", color: "#64748b" }}>
                      {org.id.slice(0, 8)}…
                    </td>
                    <td data-label="Company Name" style={{ padding: "12px 16px", fontWeight: 600, color: "#1e293b" }}>
                      <button
                        type="button"
                        style={{ background: "none", border: "none", color: "#5b6cf0", fontWeight: 600, cursor: "pointer", textAlign: "left" }}
                        onClick={() => openDetails(org.id)}
                      >
                        {org.name}
                      </button>
                    </td>
                    <td data-label="CIN & GSTIN" style={{ padding: "12px 16px", fontSize: "0.85rem" }}>
                      <div><strong style={{ color: "#475569" }}>CIN:</strong> {org.cin || "—"}</div>
                      <div><strong style={{ color: "#475569" }}>GST:</strong> {org.gstin || "—"}</div>
                    </td>
                    <td data-label="Admin" style={{ padding: "12px 16px", fontSize: "0.85rem" }}>
                      <div>{org.admin_name || "—"}</div>
                      <div style={{ color: "#64748b" }}>{org.admin_email || "—"}</div>
                    </td>
                    <td data-label="Plan" style={{ padding: "12px 16px", fontSize: "0.85rem" }}>
                      {org.subscription?.plan_name || "Starter Trial"}
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      {statusBadge(org.status)}
                    </td>
                    <td data-label="Registered Date" style={{ padding: "12px 16px", fontSize: "0.85rem", color: "#64748b" }}>
                      {new Date(org.created_at).toLocaleDateString()}
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          onClick={() => openDetails(org.id)}
                        >
                          View Profile
                        </button>

                        {org.status === "pending" && (
                          <button
                            type="button"
                            className="admin-btn admin-btn--primary"
                            style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                            onClick={() => handleStatusChange(org.id, "active", "Approved by Super Admin")}
                          >
                            Approve
                          </button>
                        )}

                        {org.status === "active" && (
                          <button
                            type="button"
                            className="admin-btn"
                            style={{ padding: "4px 8px", fontSize: "0.8rem", background: "#fee2e2", color: "#b91c1c", border: "1px solid #fecaca" }}
                            onClick={() => setSuspendingOrg(org)}
                          >
                            Suspend
                          </button>
                        )}

                        {org.status === "suspended" && (
                          <button
                            type="button"
                            className="admin-btn"
                            style={{ padding: "4px 8px", fontSize: "0.8rem", background: "#d1fae5", color: "#065f46", border: "1px solid #a7f3d0" }}
                            onClick={() => handleStatusChange(org.id, "active", "Reactivated by Super Admin")}
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination Footer */}
      {total > 15 && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "1rem" }}>
          <span style={{ fontSize: "0.85rem", color: "#64748b" }}>
            Showing {organizations.length} of {total} organizations
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              disabled={page * 15 >= total}
              onClick={() => setPage(p => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Suspension Confirmation Modal */}
      {suspendingOrg && (
        <div className="admin-modal-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }}>
          <div className="admin-card" style={{ maxWidth: 480, width: "90%", padding: "2rem" }}>
            <h3 style={{ color: "#991b1b", marginBottom: "0.5rem" }}>⚠️ Suspend Organization</h3>
            <p style={{ color: "#475569", fontSize: "0.9rem", marginBottom: "1rem" }}>
              Are you sure you want to suspend <strong>{suspendingOrg.name}</strong>?
              All company users will be blocked from initiating transactions.
            </p>
            <div className="admin-field" style={{ marginBottom: "1.5rem" }}>
              <label>Reason for Suspension * (Mandatory)</label>
              <textarea
                className="admin-input"
                rows={3}
                placeholder="e.g. Compliance review, non-payment, or policy violation…"
                value={suspensionReason}
                onChange={(e) => setSuspensionReason(e.target.value)}
                required
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
              <button
                type="button"
                className="admin-btn admin-btn--secondary"
                onClick={() => setSuspendingOrg(null)}
                disabled={actionBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn"
                style={{ background: "#dc2626", color: "#fff" }}
                disabled={!suspensionReason.trim() || actionBusy}
                onClick={() => handleStatusChange(suspendingOrg.id, "suspended", undefined, suspensionReason)}
              >
                {actionBusy ? "Suspending…" : "Confirm Suspension"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Organization Detailed Profile Drawer / Modal */}
      {selectedOrgId && (
        <div
          className="admin-modal-backdrop"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(6px)",
            display: "flex",
            justifyContent: "flex-end",
            zIndex: 90,
          }}
          onClick={() => setSelectedOrgId(null)}
        >
          <div
            className="admin-profile-drawer"
            style={{
              background: "#ffffff",
              width: "100%",
              maxWidth: 780,
              height: "100%",
              overflowY: "auto",
              padding: "2rem",
              boxShadow: "-8px 0 35px rgba(0, 0, 0, 0.2)",
              display: "flex",
              flexDirection: "column",
              gap: "1.5rem",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "1px solid #edf0fe", paddingBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: "1.4rem", color: "var(--ink, #1e1b4b)", fontWeight: 700 }}>
                    {orgDetails?.organization?.name || "Organization Profile"}
                  </h2>
                  {orgDetails?.organization?.status && statusBadge(orgDetails.organization.status)}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px", fontSize: "0.85rem", color: "var(--ink-soft, #5b5a7a)" }}>
                  <span>Org ID:</span>
                  <code style={{ background: "#f0f2fe", color: "#5b6cf0", padding: "2px 8px", borderRadius: 6, fontSize: "0.8rem", fontWeight: 600 }}>
                    {orgDetails?.organization?.id || selectedOrgId}
                  </code>
                </div>
              </div>
              <button
                type="button"
                style={{
                  background: "#f0f2fe",
                  border: "none",
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  fontSize: "1.2rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#5b6cf0",
                  fontWeight: "bold",
                }}
                onClick={() => setSelectedOrgId(null)}
                aria-label="Close Profile"
              >
                ✕
              </button>
            </div>

            {loadingDetails || (!orgDetails && !detailsError) ? (
              <div style={{ padding: "3rem", textAlign: "center", color: "var(--ink-soft)" }}>
                <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>⚡</div>
                <p>Loading full organization details…</p>
              </div>
            ) : detailsError ? (
              <LoadError
                label="Unable to load organization details"
                message={detailsError}
                onRetry={() => {
                  if (selectedOrgId) void openDetails(selectedOrgId);
                }}
              />
            ) : (() => {
              if (!orgDetails) return null;
              const org = orgDetails.organization;
              const admin = orgDetails.admin;
              const adminPassword = (admin as any)?.password || org.admin_password || "";
              const sub = orgDetails.subscription || org.subscription;
              let features: string[] = [];
              try {
                if (sub?.features_json) {
                  features = JSON.parse(sub.features_json);
                }
              } catch {
                features = [];
              }

              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
                  {/* Action Banner if Pending or Suspended */}
                  {org.status === "pending" && (
                    <div style={{ background: "#fef3c7", border: "1px solid #fde68a", padding: "12px 16px", borderRadius: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <strong style={{ color: "#92400e", display: "block" }}>⏳ Awaiting Super Admin Approval</strong>
                        <span style={{ color: "#b45309", fontSize: "0.85rem" }}>Review corporate details below before granting active platform access.</span>
                      </div>
                      <button
                        type="button"
                        className="admin-btn admin-btn--primary"
                        style={{ height: "36px", padding: "0 16px", fontSize: "0.85rem" }}
                        onClick={() => handleStatusChange(org.id, "active", "Approved by Super Admin")}
                      >
                        Approve Organization
                      </button>
                    </div>
                  )}

                  {org.status === "suspended" && (
                    <div style={{ background: "#fee2e2", border: "1px solid #fca5a5", padding: "12px 16px", borderRadius: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <strong style={{ color: "#991b1b", display: "block" }}>⚠️ Organization Suspended</strong>
                        <span style={{ color: "#b91c1c", fontSize: "0.85rem" }}>
                          Reason: {org.suspension_reason || "Administrative review"}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="admin-btn admin-btn--secondary"
                        style={{ height: "36px", padding: "0 16px", fontSize: "0.85rem" }}
                        onClick={() => handleStatusChange(org.id, "active", "Reactivated by Super Admin")}
                      >
                        Reactivate Access
                      </button>
                    </div>
                  )}

                  {/* Section 1: Company Information */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>🏢</span> Company Information
                      </h3>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.85rem", fontSize: "0.88rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Company Name</label>
                        <strong style={{ color: "var(--ink)" }}>{org.name || "—"}</strong>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>CIN Number</label>
                        <strong style={{ color: "var(--ink)", fontFamily: "monospace" }}>{org.cin || "—"}</strong>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>GST Number (GSTIN)</label>
                        <strong style={{ color: "var(--ink)", fontFamily: "monospace" }}>{org.gstin || "—"}</strong>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Company Type</label>
                        <span style={{ color: "var(--ink)" }}>{org.company_type || "Private Limited"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Industry Sector</label>
                        <span style={{ color: "var(--ink)" }}>{org.industry || "—"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Registered Country</label>
                        <span style={{ color: "var(--ink)" }}>{org.country || "India"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>City & State</label>
                        <span style={{ color: "var(--ink)" }}>{[org.city, org.state].filter(Boolean).join(", ") || "—"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>PIN Code</label>
                        <span style={{ color: "var(--ink)" }}>{org.pin_code || (org as any).pincode || "—"}</span>
                      </div>
                    </div>
                    <div style={{ marginTop: "0.85rem", paddingTop: "0.85rem", borderTop: "1px solid #f0f2fd", fontSize: "0.88rem" }}>
                      <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Registered Address</label>
                      <span style={{ color: "var(--ink)" }}>{org.address || "—"}</span>
                    </div>
                    {org.internal_remarks && (
                      <div style={{ marginTop: "0.75rem", fontSize: "0.85rem", background: "#f8f9fe", padding: "8px 12px", borderRadius: 8 }}>
                        <strong style={{ color: "#5b6cf0" }}>Internal Remarks:</strong> {org.internal_remarks}
                      </div>
                    )}
                  </div>

                  {/* Section 2: Authorized Representative */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>👔</span> Authorized Representative
                      </h3>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.85rem", fontSize: "0.88rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Representative Name</label>
                        <strong style={{ color: "var(--ink)" }}>{org.rep_name || "—"}</strong>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Designation</label>
                        <span style={{ color: "var(--ink)" }}>{org.rep_designation || "Director / Authorized Signatory"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Corporate Email</label>
                        <span style={{ color: "var(--ink)" }}>{org.rep_email || "—"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Contact Number</label>
                        <span style={{ color: "var(--ink)" }}>{org.rep_phone || "—"}</span>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Organization Admin Account */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>👤</span> Organization Admin Account
                      </h3>
                      {admin?.status && (
                        <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: 10, background: admin.status === "active" ? "#dcfce7" : "#fee2e2", color: admin.status === "active" ? "#15803d" : "#b91c1c", fontWeight: 600 }}>
                          {admin.status.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.85rem", fontSize: "0.88rem" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Admin Full Name</label>
                        <strong style={{ color: "var(--ink)" }}>{admin?.name || org.admin_name || "—"}</strong>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Admin Email (Login ID)</label>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                          <strong style={{ color: "#5b6cf0" }}>{admin?.email || org.admin_email || "—"}</strong>
                          {(admin?.email || org.admin_email) && (
                            <button
                              type="button"
                              title="Copy email"
                              onClick={() => copyText(admin?.email || org.admin_email || "", "admin-email")}
                              style={{ background: "none", border: "none", cursor: "pointer", fontSize: "0.8rem", opacity: 0.7 }}
                            >
                              {copiedField === "admin-email" ? "✓" : "📋"}
                            </button>
                          )}
                        </div>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Admin Password</label>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                          <span
                            style={{
                              fontFamily: showOrgAdminPassword ? "monospace" : "inherit",
                              fontSize: "0.88rem",
                              fontWeight: 600,
                              color: showOrgAdminPassword ? "#4338ca" : "var(--ink)",
                              background: "#f1f5f9",
                              padding: "2px 8px",
                              borderRadius: "6px",
                            }}
                          >
                            {showOrgAdminPassword
                              ? (adminPassword || "Not available")
                              : "••••••••••••"}
                          </span>
                          <button
                            type="button"
                            title={showOrgAdminPassword ? "Hide password" : "Show password"}
                            onClick={() => setShowOrgAdminPassword(!showOrgAdminPassword)}
                            style={{
                              background: "none",
                              border: "1px solid #cbd5e1",
                              borderRadius: "6px",
                              padding: "2px 6px",
                              cursor: "pointer",
                              fontSize: "0.8rem",
                            }}
                          >
                            {showOrgAdminPassword ? "🙈" : "👁️"}
                          </button>
                          <button
                            type="button"
                            title="Copy password"
                            disabled={!adminPassword}
                            onClick={() => copyText(adminPassword, "admin-password")}
                            style={{
                              background: "none",
                              border: "1px solid #cbd5e1",
                              borderRadius: "6px",
                              padding: "2px 6px",
                              cursor: "pointer",
                              fontSize: "0.8rem",
                            }}
                          >
                            {copiedField === "admin-password" ? "✓" : "📋"}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Contact Number</label>
                        <span style={{ color: "var(--ink)" }}>{admin?.phone || org.admin_phone || "—"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Platform Role</label>
                        <span style={{ color: "var(--ink)", fontWeight: 600 }}>Organization Administrator</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Account Created On</label>
                        <span style={{ color: "var(--ink)" }}>{admin?.created_at ? new Date(admin.created_at).toLocaleString() : "—"}</span>
                      </div>
                      <div>
                        <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Last Login Activity</label>
                        <span style={{ color: "var(--ink)" }}>{admin?.last_login_at ? new Date(admin.last_login_at).toLocaleString() : "Not signed in yet"}</span>
                      </div>
                    </div>
                  </div>

                  {/* Section 4: Subscription Information */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>💳</span> Subscription & Plan Details
                      </h3>
                      {sub?.status && (
                        <span style={{ fontSize: "0.75rem", padding: "2px 8px", borderRadius: 10, background: "#ede9fe", color: "#6d28d9", fontWeight: 600, textTransform: "capitalize" }}>
                          {sub.status} Tier
                        </span>
                      )}
                    </div>
                    {sub ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.85rem", fontSize: "0.88rem" }}>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Selected Plan</label>
                            <strong style={{ color: "var(--ink)", fontSize: "1rem" }}>{sub.plan_name || "Starter"}</strong>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Billing Cycle</label>
                            <span style={{ color: "var(--ink)", textTransform: "capitalize", fontWeight: 600 }}>{sub.billing_cycle || "Monthly"}</span>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Start Date</label>
                            <span style={{ color: "var(--ink)" }}>{sub.start_date ? new Date(sub.start_date).toLocaleDateString() : "—"}</span>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Expiry Date</label>
                            <span style={{ color: "#b45309", fontWeight: 600 }}>{sub.expiry_date ? new Date(sub.expiry_date).toLocaleDateString() : "—"}</span>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Grace Period</label>
                            <span style={{ color: "var(--ink)" }}>{sub.grace_period_days ?? 7} Days</span>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Max Users Allowed</label>
                            <span style={{ color: "var(--ink)" }}>{sub.max_users ?? 10} Users</span>
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase" }}>Max Transaction Limit</label>
                            <span style={{ color: "var(--ink)" }}>{formatINR(sub.max_transaction_limit_paise)}</span>
                          </div>
                        </div>

                        {features.length > 0 && (
                          <div style={{ marginTop: "0.5rem", paddingTop: "0.75rem", borderTop: "1px solid #f0f2fd" }}>
                            <label style={{ display: "block", fontSize: "0.75rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase", marginBottom: "6px" }}>Included Platform Capabilities</label>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                              {features.map((feat, i) => (
                                <span key={i} style={{ background: "#f0fdf4", color: "#166534", border: "1px solid #bbf7d0", fontSize: "0.75rem", padding: "3px 8px", borderRadius: 6, fontWeight: 500 }}>
                                  ✓ {feat}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p style={{ color: "var(--ink-soft)", margin: 0, fontSize: "0.9rem" }}>No active subscription recorded.</p>
                    )}
                  </div>

                  {/* Section 5: Registered Users */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>👥</span> Registered Organization Users ({orgDetails.users?.length || 0})
                      </h3>
                    </div>
                    {orgDetails.users && orgDetails.users.length > 0 ? (
                      <div className="admin-table-container" style={{ borderRadius: "10px", boxShadow: "none", border: "1px solid #edf0fe" }}>
                        <table className="admin-table" style={{ fontSize: "0.85rem" }}>
                          <thead>
                            <tr>
                              <th>User / Email</th>
                              <th>Name</th>
                              <th>Role</th>
                              <th>Status</th>
                              <th>Joined</th>
                            </tr>
                          </thead>
                          <tbody>
                            {orgDetails.users.map((u) => (
                              <tr key={u.id}>
                                <td data-label="User / Email">
                                  <strong style={{ color: "var(--ink)" }}>{u.email}</strong>
                                </td>
                                <td data-label="Name">{u.name || "—"}</td>
                                <td data-label="Role">
                                  <span style={{ textTransform: "uppercase", fontSize: "0.75rem", fontWeight: 600, color: "#5b6cf0" }}>
                                    {u.role}
                                  </span>
                                </td>
                                <td data-label="Status">
                                  <span style={{ fontSize: "0.75rem", padding: "2px 6px", borderRadius: 8, background: (u.status || "active") === "active" ? "#dcfce7" : "#fee2e2", color: (u.status || "active") === "active" ? "#15803d" : "#b91c1c", fontWeight: 600 }}>
                                    {(u.status || "active").toUpperCase()}
                                  </span>
                                </td>
                                <td data-label="Joined" style={{ color: "var(--ink-soft)" }}>
                                  {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p style={{ color: "var(--ink-soft)", margin: 0, fontSize: "0.9rem" }}>No additional users registered under this organization yet.</p>
                    )}
                  </div>

                  {/* Section 6: Audit History */}
                  <div className="admin-card" style={{ padding: "1.25rem", borderRadius: "14px" }}>
                    <div className="admin-card__header" style={{ marginBottom: "1rem" }}>
                      <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>📋</span> Audit & Compliance History ({orgDetails.audits?.length || 0})
                      </h3>
                    </div>
                    {orgDetails.audits && orgDetails.audits.length > 0 ? (
                      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                        {orgDetails.audits.slice(0, 6).map((a) => (
                          <li key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: "#f8f9fe", borderRadius: 8, fontSize: "0.82rem" }}>
                            <div>
                              <code style={{ color: "#5b6cf0", fontWeight: 600 }}>{a.action}</code>
                              <span style={{ color: "var(--ink-soft)", marginLeft: "8px" }}>Entity: {a.entity_type}</span>
                            </div>
                            <span style={{ color: "var(--ink-soft)", fontSize: "0.78rem" }}>
                              {a.created_at ? new Date(a.created_at).toLocaleString() : "—"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p style={{ color: "var(--ink-soft)", margin: 0, fontSize: "0.9rem" }}>No audit log events recorded yet.</p>
                    )}
                  </div>

                  {/* Drawer Footer Actions */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "1rem", borderTop: "1px solid #edf0fe" }}>
                    <div style={{ display: "flex", gap: "8px" }}>
                      {org.status === "pending" && (
                        <button
                          type="button"
                          className="admin-btn admin-btn--primary"
                          disabled={actionBusy}
                          onClick={() => handleStatusChange(org.id, "active", "Approved by Super Admin")}
                        >
                          Approve Organization
                        </button>
                      )}
                      {org.status === "active" && (
                        <button
                          type="button"
                          className="admin-btn admin-btn--danger"
                          disabled={actionBusy}
                          onClick={() => setSuspendingOrg(org)}
                        >
                          Suspend Organization
                        </button>
                      )}
                      {org.status === "suspended" && (
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          disabled={actionBusy}
                          onClick={() => handleStatusChange(org.id, "active", "Reactivated by Super Admin")}
                        >
                          Reactivate Organization
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      onClick={() => setSelectedOrgId(null)}
                    >
                      Close Profile
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
