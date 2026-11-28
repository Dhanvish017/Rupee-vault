import { useState, useEffect, useCallback } from "react";
import {
  fetchOrgAdmins,
  resetOrgAdminPassword,
  toggleOrgAdminStatus,
  type OrgAdminRecord,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

export default function AdminOrgAdmins() {
  const [admins, setAdmins] = useState<OrgAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Temporary password modal state
  const [tempPasswordModal, setTempPasswordModal] = useState<{
    adminEmail: string;
    orgName: string;
    tempPassword: string;
  } | null>(null);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOrgAdmins();
      setAdmins(res.admins);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  const handleResetPassword = async (admin: OrgAdminRecord) => {
    if (!confirm(`Are you sure you want to reset password for ${admin.email}? A temporary password will be generated.`)) return;
    setBusyId(admin.id);
    setActionError(null);
    try {
      const res = await resetOrgAdminPassword(admin.id);
      setTempPasswordModal({
        adminEmail: admin.email,
        orgName: admin.company_name,
        tempPassword: res.temporaryPassword,
      });
      await loadAdmins();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (admin: OrgAdminRecord) => {
    const nextStatus = admin.status === "active" ? "disabled" : "active";
    const promptMsg = nextStatus === "disabled"
      ? `Disable login for ${admin.email}?`
      : `Re-enable login access for ${admin.email}?`;
    if (!confirm(promptMsg)) return;

    setBusyId(admin.id);
    setActionError(null);
    try {
      await toggleOrgAdminStatus(admin.id, nextStatus);
      await loadAdmins();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const filteredAdmins = admins.filter((a) => {
    const q = search.toLowerCase();
    return (
      a.email.toLowerCase().includes(q) ||
      a.company_name.toLowerCase().includes(q) ||
      (a.name && a.name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="admin-org-admins">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Organization Administrators</h1>
        </div>
      </div>

      {error && (
        <LoadError
          label="Unable to load organization admins"
          message={error}
          onRetry={() => void loadAdmins()}
        />
      )}
      {actionError && (
        <LoadError
          label="Administrator update failed"
          message={actionError}
          onRetry={() => setActionError(null)}
          retryLabel="Dismiss"
        />
      )}

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <input
          type="text"
          className="admin-input"
          placeholder="Search admin by email, name, or organization…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading organization admins…</div>
        ) : filteredAdmins.length === 0 && !error ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No administrators found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Admin Email</th>
                  <th style={{ padding: "12px 16px" }}>Organization</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Created At</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredAdmins.map((admin) => (
                  <tr key={admin.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Admin Email" style={{ padding: "12px 16px", fontWeight: 600 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span>{admin.email}</span>
                        <button
                          type="button"
                          title="Copy email"
                          onClick={() => copyToClipboard(admin.email, `email-${admin.id}`)}
                          style={{
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            fontSize: "0.8rem",
                            opacity: 0.7,
                          }}
                        >
                          {copiedId === `email-${admin.id}` ? "✓" : "📋"}
                        </button>
                      </div>
                      {admin.name && <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 400 }}>{admin.name}</div>}
                    </td>
                    <td data-label="Organization" style={{ padding: "12px 16px" }}>{admin.company_name}</td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          background: admin.status === "active" ? "#d1fae5" : "#fee2e2",
                          color: admin.status === "active" ? "#065f46" : "#991b1b",
                          padding: "3px 10px",
                          borderRadius: 12,
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          textTransform: "capitalize",
                        }}
                      >
                        {admin.status}
                      </span>
                    </td>
                    <td data-label="Created At" style={{ padding: "12px 16px", fontSize: "0.85rem", color: "#64748b" }}>
                      {new Date(admin.created_at).toLocaleDateString()}
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          disabled={busyId === admin.id}
                          onClick={() => handleResetPassword(admin)}
                        >
                          Reset Password
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          style={{
                            padding: "4px 8px",
                            fontSize: "0.8rem",
                            background: admin.status === "active" ? "#fef3c7" : "#d1fae5",
                            color: admin.status === "active" ? "#92400e" : "#065f46",
                            border: "1px solid #e2e8f0",
                          }}
                          disabled={busyId === admin.id}
                          onClick={() => handleToggleStatus(admin)}
                        >
                          {admin.status === "active" ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Temporary Password Modal */}
      {tempPasswordModal && (
        <div
          className="admin-modal-backdrop"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
          }}
        >
          <div className="admin-card" style={{ maxWidth: 480, width: "90%", padding: "2rem", textAlign: "center" }}>
            <h3 style={{ marginBottom: "0.5rem" }}>🔑 Password Reset Successful</h3>
            <p style={{ color: "#475569", fontSize: "0.9rem", marginBottom: "1.5rem" }}>
              A new temporary password has been issued for <strong>{tempPasswordModal.adminEmail}</strong> ({tempPasswordModal.orgName}).
            </p>

            <div
              style={{
                background: "#fef3c7",
                border: "1px solid #fde68a",
                padding: "1rem",
                borderRadius: 8,
                marginBottom: "1.5rem",
              }}
            >
              <span style={{ fontSize: "0.85rem", color: "#92400e", display: "block", marginBottom: 4 }}>
                One-Time Temporary Password:
              </span>
              <code style={{ fontSize: "1.25rem", fontWeight: "bold", color: "#b45309" }}>
                {tempPasswordModal.tempPassword}
              </code>
            </div>

            <p style={{ fontSize: "0.8rem", color: "#64748b", marginBottom: "1.5rem" }}>
              Share this password with the administrator. They will be prompted to change it upon signing in.
            </p>

            <button
              type="button"
              className="admin-btn admin-btn--primary"
              style={{ width: "100%" }}
              onClick={() => setTempPasswordModal(null)}
            >
              Done & Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
