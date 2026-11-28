import { useState, useEffect, type FormEvent } from "react";
import {
  fetchOrgDepartments,
  createOrgDepartment,
  updateOrgDepartment,
  type OrgDepartment,
  formatINR,
} from "../../../../lib/orgadmin";

export default function OrgDepartments() {
  const [departments, setDepartments] = useState<OrgDepartment[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingDept, setEditingDept] = useState<OrgDepartment | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    code: "",
    description: "",
    budget_paise: 5000000,
    status: "active",
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetchOrgDepartments();
      setDepartments(res.departments);
    } catch {
      setDepartments([]);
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
      await createOrgDepartment({
        ...formData,
        status: formData.status as "active" | "inactive",
      });
      setShowAddModal(false);
      setFormData({
        name: "",
        code: "",
        description: "",
        budget_paise: 5000000,
        status: "active",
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
    if (!editingDept) return;
    setSubmitting(true);
    try {
      await updateOrgDepartment(editingDept.id, {
        name: editingDept.name,
        code: editingDept.code,
        description: editingDept.description,
        budget_paise: editingDept.budget_paise,
        status: editingDept.status,
      });
      setEditingDept(null);
      await loadData();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="org-departments">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Department Management</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setShowAddModal(true)}
        >
          ➕ Create Department
        </button>
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading departments…</div>
        ) : departments.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No departments found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Code</th>
                  <th style={{ padding: "12px 16px" }}>Department Name</th>
                  <th style={{ padding: "12px 16px" }}>Description</th>
                  <th style={{ padding: "12px 16px" }}>Active Members</th>
                  <th style={{ padding: "12px 16px" }}>Approved Budget</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {departments.map((d) => (
                  <tr key={d.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Code" style={{ padding: "12px 16px", fontFamily: "monospace", fontWeight: 700, color: "#4f46e5" }}>
                      {d.code || "—"}
                    </td>
                    <td data-label="Department Name" style={{ padding: "12px 16px", fontWeight: 600, color: "#1e293b" }}>
                      {d.name}
                    </td>
                    <td data-label="Description" style={{ padding: "12px 16px", fontSize: 13, color: "#64748b" }}>
                      {d.description || "General Corporate Department"}
                    </td>
                    <td data-label="Active Members" style={{ padding: "12px 16px", fontWeight: 600 }}>
                      👥 {d.member_count || d.employee_count || 0} Members
                    </td>
                    <td data-label="Approved Budget" style={{ padding: "12px 16px", fontWeight: 700, color: "#10b981" }}>
                      {formatINR(d.budget_paise || 0)}
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          background: d.status === "active" ? "#d1fae5" : "#fee2e2",
                          color: d.status === "active" ? "#065f46" : "#991b1b",
                          padding: "3px 10px",
                          borderRadius: 12,
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          textTransform: "capitalize",
                        }}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <button
                        type="button"
                        className="admin-btn admin-btn--secondary"
                        style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                        onClick={() => setEditingDept(d)}
                      >
                        Edit Budget
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Department Modal */}
      {showAddModal && (
        <div className="admin-modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="admin-modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Create New Department</h3>
            <p className="admin-modal__sub">Define business division and fiscal budget</p>

            {errorMsg && (
              <div className="callout callout--warn" style={{ marginBottom: "1rem" }}>
                <strong>Error:</strong> {errorMsg}
              </div>
            )}

            <form onSubmit={handleAddSubmit}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="admin-field">
                  <label>Department Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    placeholder="e.g. Research & Development"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Department Code</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. RND"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="admin-field">
                  <label>Description</label>
                  <textarea
                    className="admin-input"
                    rows={2}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Budget Allocation (₹)</label>
                  <input
                    type="number"
                    className="admin-input"
                    value={formData.budget_paise / 100}
                    onChange={(e) => setFormData({ ...formData, budget_paise: Number(e.target.value) * 100 })}
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  Save Department
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Department Modal */}
      {editingDept && (
        <div className="admin-modal-overlay" onClick={() => setEditingDept(null)}>
          <div className="admin-modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <h3>✏️ Edit Department & Budget</h3>
            <p className="admin-modal__sub">{editingDept.name} ({editingDept.code})</p>

            <form onSubmit={handleEditSubmit}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="admin-field">
                  <label>Department Name</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingDept.name}
                    onChange={(e) => setEditingDept({ ...editingDept, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Budget Allocation (₹)</label>
                  <input
                    type="number"
                    className="admin-input"
                    value={editingDept.budget_paise / 100}
                    onChange={(e) => setEditingDept({ ...editingDept, budget_paise: Number(e.target.value) * 100 })}
                  />
                </div>
                <div className="admin-field">
                  <label>Status</label>
                  <select
                    className="admin-input"
                    value={editingDept.status}
                    onChange={(e) => setEditingDept({ ...editingDept, status: e.target.value as any })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setEditingDept(null)}>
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

