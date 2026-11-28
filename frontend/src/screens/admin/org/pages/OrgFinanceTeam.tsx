import { useState, useEffect, type FormEvent } from "react";
import {
  fetchOrgFinanceUsers,
  createOrgFinanceUser,
  updateOrgFinanceUser,
  type OrgFinanceProfile,
} from "../../../../lib/orgadmin";

const FINANCE_DESIGNATIONS = [
  "Finance Manager",
  "Finance Executive",
  "Accounts Payable",
  "Payroll Manager",
  "Finance Approver",
];

const ALL_PERMISSIONS = [
  { id: "VIEW_DASHBOARD", label: "View Dashboard" },
  { id: "CREATE_BILLS", label: "Create Bills" },
  { id: "UPLOAD_INVOICES", label: "Upload Invoices" },
  { id: "VIEW_VENDORS", label: "View Vendors" },
  { id: "PROCESS_PAYMENTS", label: "Process Payments" },
  { id: "VIEW_WALLET", label: "View Wallet" },
  { id: "MANAGE_EXPENSES", label: "Manage Expenses" },
  { id: "MANAGE_PAYROLL", label: "Manage Payroll" },
  { id: "APPROVE_CORPORATE_BUDGET", label: "Approve Corporate Budget" },
  { id: "VIEW_REPORTS", label: "View Reports" },
  { id: "EXPORT_REPORTS", label: "Export Reports" },
];

export default function OrgFinanceTeam() {
  const [financeUsers, setFinanceUsers] = useState<OrgFinanceProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingUser, setEditingUser] = useState<OrgFinanceProfile | null>(null);

  // Form
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    employee_id: "",
    designation: "Finance Executive",
    permissions: ["VIEW_DASHBOARD", "CREATE_BILLS", "PROCESS_PAYMENTS"],
    password: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetchOrgFinanceUsers();
      setFinanceUsers(res.financeUsers);
    } catch {
      setFinanceUsers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await createOrgFinanceUser(formData);
      setShowAddModal(false);
      setFormData({
        name: "",
        email: "",
        phone: "",
        employee_id: "",
        designation: "Finance Executive",
        permissions: ["VIEW_DASHBOARD", "CREATE_BILLS", "PROCESS_PAYMENTS"],
        password: "",
      });
      await loadData();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSubmitting(true);
    try {
      let perms: string[] = [];
      try {
        perms = JSON.parse(editingUser.permissions_json);
      } catch {
        perms = [];
      }
      await updateOrgFinanceUser(editingUser.id, {
        name: editingUser.name,
        phone: editingUser.phone,
        designation: editingUser.designation,
        permissions: perms,
        status: editingUser.status,
      });
      setEditingUser(null);
      await loadData();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const togglePermission = (permId: string) => {
    setFormData((prev) => {
      const exists = prev.permissions.includes(permId);
      return {
        ...prev,
        permissions: exists
          ? prev.permissions.filter((p) => p !== permId)
          : [...prev.permissions, permId],
      };
    });
  };

  const filtered = financeUsers.filter((u) =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase()) ||
    u.designation.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="org-finance-team">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Finance Team Management</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setShowAddModal(true)}
        >
          ➕ Add Finance User
        </button>
      </div>

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "12px 16px" }}>
        <input
          type="text"
          className="admin-input"
          placeholder="Search finance team members by name, email, or designation…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading finance roster…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No finance team members found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Member Name</th>
                  <th style={{ padding: "12px 16px" }}>Designation</th>
                  <th style={{ padding: "12px 16px" }}>Authorizations & Permissions</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Created Date</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => {
                  let perms: string[] = [];
                  try {
                    perms = JSON.parse(u.permissions_json || "[]");
                  } catch {
                    perms = [];
                  }
                  const canApprove = perms.includes("APPROVE_CORPORATE_BUDGET");
                  return (
                    <tr key={u.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td data-label="Member Name" style={{ padding: "12px 16px" }}>
                        <div style={{ fontWeight: 600, color: "#1e293b" }}>{u.name}</div>
                        <div style={{ fontSize: 12, color: "#64748b" }}>{u.email} {u.phone ? `· ${u.phone}` : ""}</div>
                      </td>
                      <td data-label="Designation" style={{ padding: "12px 16px", fontWeight: 500 }}>
                        <span style={{ background: "#eef2ff", color: "#4338ca", padding: "3px 10px", borderRadius: 8, fontSize: 12, fontWeight: 600 }}>
                          {u.designation}
                        </span>
                      </td>
                      <td data-label="Authorizations & Permissions" style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxWidth: 360 }}>
                          {canApprove && (
                            <span style={{ background: "#d1fae5", color: "#065f46", padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 700 }}>
                              ✓ Budget Approver
                            </span>
                          )}
                          <span style={{ fontSize: 11, color: "#64748b" }}>
                            {perms.length} Permissions Active
                          </span>
                        </div>
                      </td>
                      <td data-label="Status" style={{ padding: "12px 16px" }}>
                        <span
                          style={{
                            background: u.status === "active" ? "#d1fae5" : "#fee2e2",
                            color: u.status === "active" ? "#065f46" : "#991b1b",
                            padding: "3px 10px",
                            borderRadius: 12,
                            fontSize: "0.8rem",
                            fontWeight: 600,
                            textTransform: "capitalize",
                          }}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td data-label="Created Date" style={{ padding: "12px 16px", fontSize: 12, color: "#64748b" }}>
                        {new Date(u.created_at).toLocaleDateString("en-IN")}
                      </td>
                      <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          onClick={() => setEditingUser(u)}
                        >
                          Edit Permissions
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Finance User Modal */}
      {showAddModal && (
        <div className="admin-modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="admin-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Add Finance Team User</h3>
            <p className="admin-modal__sub">Assign role, corporate designations, and operational permissions</p>

            {errorMsg && (
              <div className="callout callout--warn" style={{ marginBottom: "1rem" }}>
                <strong>Error:</strong> {errorMsg}
              </div>
            )}

            <form onSubmit={handleAddSubmit}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
                <div className="admin-field">
                  <label>Full Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Corporate Email *</label>
                  <input
                    type="email"
                    className="admin-input"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Phone Number</label>
                  <input
                    type="tel"
                    className="admin-input"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Finance Designation</label>
                  <select
                    className="admin-input"
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                  >
                    {FINANCE_DESIGNATIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
                  <label>Initial Login Password (optional)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="Leave blank to auto-generate"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  />
                </div>
              </div>

              {/* Granular Permissions Checkboxes */}
              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 8, color: "var(--ink)" }}>
                  Operational Permissions:
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
                  {ALL_PERMISSIONS.map((p) => {
                    const checked = formData.permissions.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 12,
                          background: checked ? "#f0f2fe" : "#f8fafc",
                          padding: "6px 10px",
                          borderRadius: 8,
                          border: checked ? "1px solid #c7d2fe" : "1px solid #e2e8f0",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePermission(p.id)}
                        />
                        <span>{p.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  {submitting ? "Saving…" : "Save Finance Member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Finance User Modal */}
      {editingUser && (
        <div className="admin-modal-overlay" onClick={() => setEditingUser(null)}>
          <div className="admin-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <h3>✏️ Edit Finance User & Permissions</h3>
            <p className="admin-modal__sub">{editingUser.name} ({editingUser.email})</p>

            <form onSubmit={handleEditSubmit}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="admin-field">
                  <label>Full Name</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingUser.name}
                    onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Designation</label>
                  <select
                    className="admin-input"
                    value={editingUser.designation}
                    onChange={(e) => setEditingUser({ ...editingUser, designation: e.target.value })}
                  >
                    {FINANCE_DESIGNATIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div className="admin-field">
                  <label>Status</label>
                  <select
                    className="admin-input"
                    value={editingUser.status}
                    onChange={(e) => setEditingUser({ ...editingUser, status: e.target.value as any })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setEditingUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
