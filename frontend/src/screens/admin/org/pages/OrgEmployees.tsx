import { useState, useEffect, type FormEvent } from "react";
import { DESIGNATION_SALARY_RUPEES } from "../../../../data/services";
import { registerPayrollBeneficiary } from "../../../../lib/payroll";
import {
  fetchOrgEmployees,
  createOrgEmployee,
  updateOrgEmployee,
  toggleOrgEmployeeStatus,
  type OrgEmployee,
} from "../../../../lib/orgadmin";

export default function OrgEmployees() {
  const [employees, setEmployees] = useState<OrgEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<OrgEmployee | null>(null);
  const [resettingEmp, setResettingEmp] = useState<OrgEmployee | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetSuccess, setResetSuccess] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    name: "",
    employee_id: "",
    email: "",
    phone: "",
    department_id: "",
    department_name: "",
    designation: "Software Engineer",
    reporting_manager: "",
    joining_date: new Date().toISOString().slice(0, 10),
    employment_type: "Full-time",
    dob: "",
    gender: "Male",
    address: "",
    password: "",
    account_number: "",
    ifsc_code: "",
    bank_name: "",
    register_beneficiary: true,
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registeringBenEmp, setRegisteringBenEmp] = useState<OrgEmployee | null>(null);
  const [benForm, setBenForm] = useState({ account_number: "", ifsc_code: "", bank_name: "", designation: "E1" });
  const [benActionMsg, setBenActionMsg] = useState<string | null>(null);
  const [benBusyId, setBenBusyId] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const empRes = await fetchOrgEmployees();
      setEmployees(empRes.employees);
    } catch (err) {
      // Do not present a failed load as an empty directory.
      setLoadError((err as Error).message || "Could not load employees.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!formData.department_name.trim()) {
      setErrorMsg("Department is required.");
      return;
    }
    setSubmitting(true);
    try {
      await createOrgEmployee(formData);
      setShowAddModal(false);
      setFormData({
        name: "",
        employee_id: "",
        email: "",
        phone: "",
        department_id: "",
        department_name: "",
        designation: "Software Engineer",
        reporting_manager: "",
        joining_date: new Date().toISOString().slice(0, 10),
        employment_type: "Full-time",
        dob: "",
        gender: "Male",
        address: "",
        password: "",
        account_number: "",
        ifsc_code: "",
        bank_name: "",
        register_beneficiary: true,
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
    if (!editingEmp) return;
    setSubmitting(true);
    try {
      await updateOrgEmployee(editingEmp.id, {
        name: editingEmp.name,
        phone: editingEmp.phone,
        department_id: editingEmp.department_id,
        department_name: editingEmp.department_name,
        designation: editingEmp.designation,
        reporting_manager: editingEmp.reporting_manager,
      });
      setEditingEmp(null);
      await loadData();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (emp: OrgEmployee) => {
    const next = emp.status === "active" ? "disabled" : "active";
    await toggleOrgEmployeeStatus(emp.id, next);
    await loadData();
  };

  const handleRegisterExisting = async (emp: OrgEmployee) => {
    if (emp.beneficiary_id && emp.registration_status !== "needs_bank_details") {
      setBenBusyId(emp.id);
      setBenActionMsg(null);
      try {
        await registerPayrollBeneficiary(emp.beneficiary_id);
        await loadData();
      } catch (err) {
        setBenActionMsg((err as Error).message);
      } finally {
        setBenBusyId(null);
      }
      return;
    }
    setRegisteringBenEmp(emp);
    setBenForm({
      account_number: "",
      ifsc_code: emp.ifsc_code || "",
      bank_name: emp.bank_name || "",
      designation: emp.designation && emp.designation in DESIGNATION_SALARY_RUPEES ? emp.designation : "E1",
    });
    setBenActionMsg(null);
  };

  const handleBeneficiaryModalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!registeringBenEmp) return;
    setSubmitting(true);
    setBenActionMsg(null);
    try {
      await registerPayrollBeneficiary(`user:${registeringBenEmp.id}`, {
        user_id: Number(registeringBenEmp.id),
        account_number: benForm.account_number.trim(),
        ifsc_code: benForm.ifsc_code.trim().toUpperCase(),
        bank_name: benForm.bank_name.trim(),
        designation: benForm.designation,
      });
      setRegisteringBenEmp(null);
      await loadData();
    } catch (err) {
      setBenActionMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = employees.filter((e) =>
    e.name.toLowerCase().includes(search.toLowerCase()) ||
    e.email.toLowerCase().includes(search.toLowerCase()) ||
    e.employee_id.toLowerCase().includes(search.toLowerCase()) ||
    (e.department_name && e.department_name.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="org-employees">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h1>Employee Management</h1>
          <span
            style={{
              background: "#fef3c7",
              color: "#92400e",
              border: "1px solid #f59e0b",
              padding: "3px 10px",
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            RAZORPAYX TEST MODE
          </span>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setShowAddModal(true)}
        >
          ➕ Add Employee
        </button>
      </div>

      {benActionMsg && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: "1rem" }}>
          <span>{benActionMsg}</span>
        </div>
      )}

      {loadError && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: "1rem" }}>
          <span>Could not load employees: {loadError}</span>
          <button type="button" className="btn" onClick={() => void loadData()}>Retry</button>
        </div>
      )}

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "12px 16px" }}>
        <input
          type="text"
          className="admin-input"
          placeholder="Search employees by name, ID, email, or department…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading employee roster…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No employees found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Employee ID</th>
                  <th style={{ padding: "12px 16px" }}>Name / Email</th>
                  <th style={{ padding: "12px 16px" }}>Department</th>
                  <th style={{ padding: "12px 16px" }}>Designation</th>
                  <th style={{ padding: "12px 16px" }}>RazorpayX Beneficiary</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((emp) => (
                  <tr key={emp.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Employee ID" style={{ padding: "12px 16px", fontFamily: "monospace", fontWeight: 700, color: "#4f46e5" }}>
                      {emp.employee_id}
                    </td>
                    <td data-label="Name / Email" style={{ padding: "12px 16px" }}>
                      <div style={{ fontWeight: 600, color: "#1e293b" }}>{emp.name}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{emp.email} {emp.phone ? `· ${emp.phone}` : ""}</div>
                    </td>
                    <td data-label="Department" style={{ padding: "12px 16px", fontSize: 13 }}>
                      {emp.department_name || "General"}
                    </td>
                    <td data-label="Designation" style={{ padding: "12px 16px", fontSize: 13, fontWeight: 500 }}>
                      {emp.designation || "Staff"}
                    </td>
                    <td data-label="RazorpayX Beneficiary" style={{ padding: "12px 16px", fontSize: 12 }}>
                      {emp.registration_status === "registered" && emp.razorpay_fund_account_id ? (
                        <div>
                          <span style={{ background: "#d1fae5", color: "#065f46", padding: "2px 8px", borderRadius: 10, fontWeight: 700 }}>
                            ✓ Registered
                          </span>
                          <div style={{ color: "#64748b", marginTop: 4, fontFamily: "monospace", fontSize: 11 }}>
                            {emp.account_number_masked} · {emp.ifsc_code}
                          </div>
                          <div style={{ color: "#475569", fontFamily: "monospace", fontSize: 11 }}>
                            {emp.razorpay_fund_account_id}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.75rem" }}
                          disabled={benBusyId === emp.id}
                          onClick={() => void handleRegisterExisting(emp)}
                        >
                          {benBusyId === emp.id
                            ? "Registering…"
                            : emp.beneficiary_id
                              ? "Register Beneficiary"
                              : "+ Add Bank & Register"}
                        </button>
                      )}
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          background: emp.status === "active" ? "#d1fae5" : "#fee2e2",
                          color: emp.status === "active" ? "#065f46" : "#991b1b",
                          padding: "3px 10px",
                          borderRadius: 12,
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          textTransform: "capitalize",
                        }}
                      >
                        {emp.status}
                      </span>
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          onClick={() => setEditingEmp(emp)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="admin-btn"
                          style={{
                            padding: "4px 8px",
                            fontSize: "0.8rem",
                            background: emp.status === "active" ? "#fee2e2" : "#d1fae5",
                            color: emp.status === "active" ? "#991b1b" : "#065f46",
                          }}
                          onClick={() => handleToggleStatus(emp)}
                        >
                          {emp.status === "active" ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          onClick={() => {
                            setResettingEmp(emp);
                            setNewPassword("Emp@" + Math.floor(100000 + Math.random() * 900000));
                            setResetSuccess(false);
                          }}
                        >
                          Reset Credentials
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

      {/* Add Employee Modal */}
      {showAddModal && (
        <div className="admin-modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="admin-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Add New Organization Employee</h3>
            <p className="admin-modal__sub">Provision personal, departmental, and login credentials</p>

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
                  <label>Employee ID *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    placeholder="e.g. EMP-105"
                    value={formData.employee_id}
                    onChange={(e) => setFormData({ ...formData, employee_id: e.target.value })}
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
                  <label>Department *</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. Engineering & IT"
                    value={formData.department_name}
                    required
                    onChange={(e) => setFormData({
                      ...formData,
                      department_id: "",
                      department_name: e.target.value,
                    })}
                  />
                  <small style={{ display: "block", marginTop: 4, color: "#64748b" }}>
                    Type the department name for this employee.
                  </small>
                </div>
                <div className="admin-field">
                  <label>Designation</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Reporting Manager</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={formData.reporting_manager}
                    onChange={(e) => setFormData({ ...formData, reporting_manager: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Employment Type</label>
                  <select
                    className="admin-input"
                    value={formData.employment_type}
                    onChange={(e) => setFormData({ ...formData, employment_type: e.target.value })}
                  >
                    <option value="Full-time">Full-time</option>
                    <option value="Part-time">Part-time</option>
                    <option value="Contract">Contract</option>
                    <option value="Intern">Intern</option>
                  </select>
                </div>
                <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
                  <label>Initial Login Password (optional - defaults to secure random)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="Leave blank to auto-generate"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Bank Account Number (optional, encrypted)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="9–18 digits for Salary Payouts"
                    maxLength={18}
                    value={formData.account_number}
                    onChange={(e) => setFormData({ ...formData, account_number: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>IFSC Code</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. HDFC0001234"
                    maxLength={11}
                    value={formData.ifsc_code}
                    onChange={(e) => setFormData({ ...formData, ifsc_code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="admin-field">
                  <label>Bank Name</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. HDFC Bank"
                    value={formData.bank_name}
                    onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
                  />
                </div>
                <div className="admin-field" style={{ display: "flex", alignItems: "center", paddingTop: 22 }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={formData.register_beneficiary}
                      onChange={(e) => setFormData({ ...formData, register_beneficiary: e.target.checked })}
                    />
                    <span>Register as RazorpayX Beneficiary (Test Mode)</span>
                  </label>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  {submitting ? "Saving…" : "Save Employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editingEmp && (
        <div className="admin-modal-overlay" onClick={() => setEditingEmp(null)}>
          <div className="admin-modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <h3>✏️ Edit Employee Details</h3>
            <p className="admin-modal__sub">{editingEmp.name} ({editingEmp.employee_id})</p>

            <form onSubmit={handleEditSubmit}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="admin-field">
                  <label>Full Name</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingEmp.name}
                    onChange={(e) => setEditingEmp({ ...editingEmp, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Phone Number</label>
                  <input
                    type="tel"
                    className="admin-input"
                    value={editingEmp.phone || ""}
                    onChange={(e) => setEditingEmp({ ...editingEmp, phone: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Department *</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. Engineering & IT"
                    value={editingEmp.department_name || ""}
                    required
                    onChange={(e) => setEditingEmp({
                      ...editingEmp,
                      department_id: "",
                      department_name: e.target.value,
                    })}
                  />
                </div>
                <div className="admin-field">
                  <label>Designation</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingEmp.designation || ""}
                    onChange={(e) => setEditingEmp({ ...editingEmp, designation: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setEditingEmp(null)}>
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

      {/* Reset Credentials Modal */}
      {resettingEmp && (
        <div className="admin-modal-overlay" onClick={() => setResettingEmp(null)}>
          <div className="admin-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3>🔑 Reset Employee Credentials</h3>
            <p className="admin-modal__sub">Reset login credentials for {resettingEmp.email}</p>

            <div style={{ background: "#f8fafc", padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>GENERATED TEMPORARY PASSWORD</div>
              <div style={{ fontSize: 18, fontFamily: "monospace", fontWeight: 700, color: "#4f46e5", marginTop: 4 }}>
                {newPassword}
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 6 }}>
                Share this credential securely with the employee. They will be prompted to change it upon first login.
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="admin-btn admin-btn--primary"
                onClick={() => {
                  navigator.clipboard.writeText(newPassword);
                  setResetSuccess(true);
                  setTimeout(() => setResettingEmp(null), 1200);
                }}
              >
                {resetSuccess ? "✓ Copied!" : "Copy & Close"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register RazorpayX Beneficiary Modal */}
      {registeringBenEmp && (
        <div className="admin-modal-overlay" onClick={() => setRegisteringBenEmp(null)}>
          <div className="admin-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <h3>🏦 Register RazorpayX Beneficiary</h3>
            <p className="admin-modal__sub">
              {registeringBenEmp.name} ({registeringBenEmp.email}) · <strong>TEST MODE</strong>
            </p>
            {benActionMsg && (
              <div className="callout callout--warn" style={{ marginBottom: 12 }}>
                {benActionMsg}
              </div>
            )}
            <form onSubmit={handleBeneficiaryModalSubmit}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="admin-field">
                  <label>Salary Grade / Designation *</label>
                  <select
                    className="admin-input"
                    value={benForm.designation}
                    onChange={(e) => setBenForm({ ...benForm, designation: e.target.value })}
                  >
                    {Object.entries(DESIGNATION_SALARY_RUPEES).map(([code, rs]) => (
                      <option key={code} value={code}>
                        {code} — ₹{rs.toLocaleString("en-IN")} / month
                      </option>
                    ))}
                  </select>
                </div>
                <div className="admin-field">
                  <label>Bank Account Number *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    minLength={9}
                    maxLength={18}
                    placeholder="9–18 digits"
                    value={benForm.account_number}
                    onChange={(e) => setBenForm({ ...benForm, account_number: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>IFSC Code *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    maxLength={11}
                    placeholder="HDFC0001234"
                    value={benForm.ifsc_code}
                    onChange={(e) => setBenForm({ ...benForm, ifsc_code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="admin-field">
                  <label>Bank Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    placeholder="HDFC Bank"
                    value={benForm.bank_name}
                    onChange={(e) => setBenForm({ ...benForm, bank_name: e.target.value })}
                  />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setRegisteringBenEmp(null)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  {submitting ? "Registering…" : "Save & Register Beneficiary"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

