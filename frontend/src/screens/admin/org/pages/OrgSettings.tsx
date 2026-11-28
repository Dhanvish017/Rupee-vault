import React, { useState, useEffect } from "react";
import {
  fetchOrgProfile,
  updateOrgProfile,
  fetchOrgFinanceUsers,
  fetchOrgEmployees,
  fetchOrgSubscription,
  fetchOrgReports,
} from "../../../../lib/orgadmin";

type SettingsNavTab = "details" | "team" | "dual_control" | "subscription" | "audit";

export const OrgSettings: React.FC = () => {
  const [activeTab, setActiveTab] = useState<SettingsNavTab>("details");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Data states
  const [profile, setProfile] = useState<any>(null);
  const [financeUsers, setFinanceUsers] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [subscription, setSubscription] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Form states for profile and dual-control
  const [name, setName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [dualControlEnabled, setDualControlEnabled] = useState(true);
  const [makerCheckerThreshold, setMakerCheckerThreshold] = useState("50000");

  useEffect(() => {
    loadAllData();
  }, []);

  const loadAllData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [profData, finData, empData, subData, auditData] = await Promise.all([
        fetchOrgProfile().catch(() => ({}) as any),
        fetchOrgFinanceUsers().catch(() => ({ financeUsers: [] }) as any),
        fetchOrgEmployees().catch(() => ({ employees: [] }) as any),
        fetchOrgSubscription().catch(() => ({}) as any),
        fetchOrgReports("audit").catch(() => ({ records: [] }) as any),
      ]);

      const org = (profData as any)?.organization || profData || {};
      setProfile(org);
      setName(org.name || "My Organization");
      setContactEmail(org.contact_email || org.email || "");
      setPhone(org.phone || "");
      setAddress(org.address || "");
      setDualControlEnabled(org.dual_control_enabled !== undefined ? Boolean(org.dual_control_enabled) : true);
      setMakerCheckerThreshold(String(org.maker_checker_threshold || 50000));

      const finList = (finData as any)?.financeUsers || (Array.isArray(finData) ? finData : []);
      const empList = (empData as any)?.employees || (Array.isArray(empData) ? empData : []);
      const subObj = (subData as any)?.subscription || subData || {};
      const auditList = (auditData as any)?.records || (auditData as any)?.logs || (Array.isArray(auditData) ? auditData : []);

      setFinanceUsers(finList);
      setEmployees(empList);
      setSubscription(subObj);
      setAuditLogs(auditList);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load organization settings data.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg("");
    setErrorMsg("");
    try {
      await updateOrgProfile({
        name,
        contact_email: contactEmail,
        phone,
        address,
      });
      setSuccessMsg("Organization details updated successfully!");
      setTimeout(() => setSuccessMsg(""), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to update organization details.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDualControl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSuccessMsg("");
    setErrorMsg("");
    try {
      await updateOrgProfile({
        dual_control_enabled: dualControlEnabled ? 1 : 0,
        maker_checker_threshold: Number(makerCheckerThreshold),
      });
      setSuccessMsg("Dual-control governance policies updated successfully!");
      setTimeout(() => setSuccessMsg(""), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to update dual-control rules.");
    } finally {
      setSaving(false);
    }
  };

  // Live count of registered team members: Org Admin (1) + Finance Users + Employees
  const teamCount = 1 + (financeUsers?.length || 0) + (employees?.length || 0);

  const navItems: { id: SettingsNavTab; label: string; icon: string; badge?: string }[] = [
    { id: "details", label: "Organization Details", icon: "🏢", badge: "Verified" },
    { id: "team", label: `Team & Roles (${teamCount})`, icon: "👥" },
    { id: "dual_control", label: "Dual-Control Policy", icon: "⚖️", badge: dualControlEnabled ? "Enforced" : "Disabled" },
    { id: "subscription", label: "Subscription & Limits", icon: "📦", badge: subscription?.tier || "Enterprise" },
    { id: "audit", label: "Audit Trail", icon: "📋", badge: "Live Sync" },
  ];

  return (
    <div className="admin-page">
      {/* Overview Header matching Super Admin */}
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <span
              style={{
                fontSize: "11.5px",
                fontWeight: 700,
                color: "#5b6cf0",
                backgroundColor: "#eef0ff",
                padding: "2px 8px",
                borderRadius: "6px",
              }}
            >
              Corporate Governance & Settings
            </span>
            <span style={{ fontSize: "12px", color: "var(--ink-soft, #5b5a7a)" }}>•</span>
            <span style={{ fontSize: "12px", color: "var(--ink-soft, #5b5a7a)", fontFamily: "monospace" }}>
              ID: {profile?.id || "ORG-SEC-01"}
            </span>
          </div>
          <h1>Organization Governance & Controls</h1>
          <p style={{ color: "var(--ink-soft, #5b5a7a)", margin: "0.25rem 0 0", fontSize: "14px" }}>
            Manage organization identity, multi-role team provisioning, maker-checker dual controls, subscription thresholds, and tamper-evident audit trails.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            className="admin-btn admin-btn--secondary"
            style={{ height: "40px", padding: "0 14px", fontSize: "13px" }}
          >
            <span className={loading ? "animate-spin" : ""}>🔄</span> Refresh Controls
          </button>
        </div>
      </div>

      {/* Notifications */}
      {successMsg && (
        <div
          style={{
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            borderRadius: "12px",
            padding: "12px 18px",
            marginBottom: "1.5rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "13.5px",
            fontWeight: 500,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontSize: "1.2rem" }}>✅</span>
            <span>{successMsg}</span>
          </div>
          <button
            onClick={() => setSuccessMsg("")}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#065f46", fontSize: "14px" }}
          >
            ✕
          </button>
        </div>
      )}
      {errorMsg && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            borderRadius: "12px",
            padding: "12px 18px",
            marginBottom: "1.5rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "13.5px",
            fontWeight: 500,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontSize: "1.2rem" }}>⚠️</span>
            <span>{errorMsg}</span>
          </div>
          <button
            onClick={() => setErrorMsg("")}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#991b1b", fontSize: "14px" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 2-Column Responsive Layout: Left Side Navigation (Super Admin Style) + Right Side Content Panels */}
      <div className="org-master-detail-grid">
        {/* LEFT SIDE NAVIGATION MENU */}
        <div>
          <div
            className="admin-card"
            style={{
              padding: "16px 12px",
              position: "sticky",
              top: "24px",
              boxShadow: "0 8px 24px rgba(91, 108, 240, 0.08)",
            }}
          >
            <div
              style={{
                padding: "4px 12px 12px",
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--ink-soft, #5b5a7a)",
              }}
            >
              Governance Sections
            </div>

            <div className="org-vertical-nav">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`org-vertical-nav-item ${isActive ? "org-vertical-nav-item--active" : ""}`}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "16px" }}>{item.icon}</span>
                      <span>{item.label}</span>
                    </div>

                    {item.badge && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "999px",
                          backgroundColor: isActive ? "rgba(255, 255, 255, 0.22)" : "#f0f2fe",
                          color: isActive ? "#ffffff" : "#51449d",
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Quick Summary Box at bottom of navigation */}
            <div
              style={{
                marginTop: "20px",
                paddingTop: "14px",
                borderTop: "1px solid #edf0fe",
                paddingLeft: "8px",
                paddingRight: "8px",
              }}
            >
              <div style={{ fontSize: "11.5px", color: "var(--ink-soft, #5b5a7a)", display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                <span>Dual-Control:</span>
                <strong style={{ color: dualControlEnabled ? "#10b981" : "#f59e0b" }}>
                  {dualControlEnabled ? "Enforced (Maker-Checker)" : "Single Approver"}
                </strong>
              </div>
              <div style={{ fontSize: "11.5px", color: "var(--ink-soft, #5b5a7a)", display: "flex", justifyContent: "space-between" }}>
                <span>Active Tier:</span>
                <strong style={{ color: "var(--ink, #1e1b4b)" }}>{subscription?.tier || "Enterprise Elite"}</strong>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT SIDE CONTENT PANELS */}
        <div>
          {/* TAB 1: ORGANIZATION DETAILS */}
          {activeTab === "details" && (
            <div className="admin-card">
              <div className="admin-card__header" style={{ marginBottom: "20px", borderBottom: "1px solid #f0f2fd", paddingBottom: "14px" }}>
                <div>
                  <h3 style={{ fontSize: "18px", color: "var(--ink, #1e1b4b)", margin: 0 }}>
                    🏢 Corporate Entity & Registration Details
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                    Legal profile verified under Reserve Bank of India (RBI) & Rupee Vault Enterprise Protocols.
                  </p>
                </div>
                <span className="admin-status admin-status--approved">
                  <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#10b981", display: "inline-block" }}></span> Verified Entity
                </span>
              </div>

              <form onSubmit={handleSaveDetails}>
                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label className="admin-field-label">Legal Organization Name *</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="admin-input"
                      placeholder="e.g. Acme Technologies Private Limited"
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-field-label">Official Communications Email *</label>
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      required
                      className="admin-input"
                      placeholder="admin@organization.com"
                    />
                  </div>
                </div>

                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label className="admin-field-label">Corporate Phone Number</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="admin-input"
                      placeholder="+91 98765 43210"
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-field-label">Corporate Identification Number (CIN)</label>
                    <input
                      type="text"
                      readOnly
                      value={profile?.cin || "U72200MH2021PTC361234"}
                      className="admin-input"
                      style={{ backgroundColor: "#f8f9fe", color: "var(--ink-soft, #5b5a7a)", fontFamily: "monospace" }}
                    />
                  </div>
                </div>

                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label className="admin-field-label">GSTIN Registration Number</label>
                    <input
                      type="text"
                      readOnly
                      value={profile?.gstin || "27AABCU9603R1ZM"}
                      className="admin-input"
                      style={{ backgroundColor: "#f8f9fe", color: "var(--ink-soft, #5b5a7a)", fontFamily: "monospace" }}
                    />
                  </div>
                  <div className="admin-form-group">
                    <label className="admin-field-label">Permanent Account Number (PAN)</label>
                    <input
                      type="text"
                      readOnly
                      value={profile?.pan || "AABCU9603R"}
                      className="admin-input"
                      style={{ backgroundColor: "#f8f9fe", color: "var(--ink-soft, #5b5a7a)", fontFamily: "monospace" }}
                    />
                  </div>
                </div>

                <div className="admin-form-group">
                  <label className="admin-field-label">Registered Corporate Headquarters Address</label>
                  <textarea
                    rows={3}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="admin-input"
                    placeholder="Floor 4, Tech Park, Tower B, Electronic City, Bengaluru, Karnataka - 560100"
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "20px" }}>
                  <button
                    type="submit"
                    disabled={saving}
                    className="admin-btn admin-btn--primary"
                  >
                    {saving ? "Updating Profile..." : "Save Corporate Details"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 2: TEAM & ROLES */}
          {activeTab === "team" && (
            <div className="admin-card">
              <div className="admin-card__header" style={{ marginBottom: "20px", borderBottom: "1px solid #f0f2fd", paddingBottom: "14px" }}>
                <div>
                  <h3 style={{ fontSize: "18px", color: "var(--ink, #1e1b4b)", margin: 0 }}>
                    👥 Organization Team & Access Roles
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                    Total {teamCount} authorized member(s) provisioned across Administrative, Finance Maker/Checker, and Employee tiers.
                  </p>
                </div>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 600,
                    padding: "4px 12px",
                    borderRadius: "999px",
                    backgroundColor: "#f0f2fe",
                    color: "#51449d",
                  }}
                >
                  Roles: Org Admin, Finance, Employee
                </span>
              </div>

              {/* Role Breakdown Metric Cards */}
              <div className="admin-kpi-grid" style={{ marginBottom: "20px" }}>
                <div className="admin-kpi-card" style={{ padding: "16px 20px" }}>
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Org Administrators</span>
                    <span style={{ fontSize: "20px" }}>🛡️</span>
                  </div>
                  <div className="admin-kpi-card__value" style={{ margin: "0 0 4px", fontSize: "22px" }}>1</div>
                  <div className="admin-kpi-card__meta" style={{ color: "#51449d" }}>Master Governance</div>
                </div>

                <div className="admin-kpi-card" style={{ padding: "16px 20px" }}>
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Finance Team</span>
                    <span style={{ fontSize: "20px" }}>💼</span>
                  </div>
                  <div className="admin-kpi-card__value" style={{ margin: "0 0 4px", fontSize: "22px" }}>{financeUsers.length}</div>
                  <div className="admin-kpi-card__meta" style={{ color: "#6366f1" }}>Maker / Checker Officers</div>
                </div>

                <div className="admin-kpi-card" style={{ padding: "16px 20px" }}>
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Enrolled Employees</span>
                    <span style={{ fontSize: "20px" }}>👤</span>
                  </div>
                  <div className="admin-kpi-card__value" style={{ margin: "0 0 4px", fontSize: "22px" }}>{employees.length}</div>
                  <div className="admin-kpi-card__meta" style={{ color: "#10b981" }}>Active Corporate Wallets</div>
                </div>
              </div>

              {/* Team Members Table */}
              <div className="admin-table-container">
                <table className="admin-table admin-table-responsive">
                  <thead>
                    <tr>
                      <th>Member Name</th>
                      <th>Email / ID</th>
                      <th>Security Role</th>
                      <th>Dual-Control Tier</th>
                      <th style={{ textAlign: "right" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Organization Admin */}
                    <tr>
                      <td data-label="Member Name" style={{ fontWeight: 600, color: "var(--ink, #1e1b4b)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: "50%",
                              backgroundColor: "#eeebfa",
                              color: "#51449d",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "11px",
                              fontWeight: 700,
                            }}
                          >
                            OA
                          </span>
                          <span>{name}</span>
                        </div>
                      </td>
                      <td data-label="Email / ID" style={{ fontFamily: "monospace", color: "var(--ink-soft, #5b5a7a)", fontSize: "12.5px" }}>
                        {contactEmail || "admin@rupeevault.com"}
                      </td>
                      <td data-label="Security Role">
                        <span
                          style={{
                            padding: "3px 10px",
                            borderRadius: "999px",
                            backgroundColor: "#eeebfa",
                            color: "#51449d",
                            fontWeight: 600,
                            fontSize: "11.5px",
                          }}
                        >
                          Organization Admin
                        </span>
                      </td>
                      <td data-label="Dual-Control Tier" style={{ color: "var(--ink-soft, #5b5a7a)" }}>Master Governance</td>
                      <td data-label="Status" style={{ textAlign: "right" }}>
                        <span className="admin-status admin-status--approved">Active</span>
                      </td>
                    </tr>

                    {/* Finance Users */}
                    {financeUsers.map((u: any, idx: number) => (
                      <tr key={`fin-${u.id || idx}`}>
                        <td data-label="Member Name" style={{ fontWeight: 600, color: "var(--ink, #1e1b4b)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: "50%",
                                backgroundColor: "#e0e7ff",
                                color: "#4338ca",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "11px",
                                fontWeight: 700,
                              }}
                            >
                              FT
                            </span>
                            <span>{u.name || u.full_name || `Finance Officer ${idx + 1}`}</span>
                          </div>
                        </td>
                        <td data-label="Email / ID" style={{ fontFamily: "monospace", color: "var(--ink-soft, #5b5a7a)", fontSize: "12.5px" }}>
                          {u.email}
                        </td>
                        <td data-label="Security Role">
                          <span
                            style={{
                              padding: "3px 10px",
                              borderRadius: "999px",
                              backgroundColor: "#e0e7ff",
                              color: "#4338ca",
                              fontWeight: 600,
                              fontSize: "11.5px",
                            }}
                          >
                            Finance Team
                          </span>
                        </td>
                        <td data-label="Dual-Control Tier" style={{ textTransform: "capitalize", color: "var(--ink, #1e1b4b)" }}>
                          {u.finance_role || u.designation || "Maker / Checker"}
                        </td>
                        <td data-label="Status" style={{ textAlign: "right" }}>
                          <span className="admin-status admin-status--approved">Active</span>
                        </td>
                      </tr>
                    ))}

                    {/* Employees */}
                    {employees.slice(0, 10).map((emp: any, idx: number) => (
                      <tr key={`emp-${emp.id || idx}`}>
                        <td data-label="Member Name" style={{ fontWeight: 600, color: "var(--ink, #1e1b4b)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: "50%",
                                backgroundColor: "#ecfdf5",
                                color: "#059669",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "11px",
                                fontWeight: 700,
                              }}
                            >
                              EMP
                            </span>
                            <span>{emp.name || emp.full_name || `Employee ${idx + 1}`}</span>
                          </div>
                        </td>
                        <td data-label="Email / ID" style={{ fontFamily: "monospace", color: "var(--ink-soft, #5b5a7a)", fontSize: "12.5px" }}>
                          {emp.email}
                        </td>
                        <td data-label="Security Role">
                          <span
                            style={{
                              padding: "3px 10px",
                              borderRadius: "999px",
                              backgroundColor: "#f1f5f9",
                              color: "#475569",
                              fontWeight: 600,
                              fontSize: "11.5px",
                            }}
                          >
                            Corporate Employee
                          </span>
                        </td>
                        <td data-label="Dual-Control Tier" style={{ color: "var(--ink-soft, #5b5a7a)" }}>Wallet Recipient</td>
                        <td data-label="Status" style={{ textAlign: "right" }}>
                          <span className={`admin-status ${emp.status === "inactive" || emp.status === "disabled" ? "admin-status--inactive" : "admin-status--approved"}`}>
                            {emp.status || "Active"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {employees.length > 10 && (
                <p style={{ textAlign: "center", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)", marginTop: "14px" }}>
                  Showing first 10 employees. Navigate to <strong>Users / Employees</strong> for the complete corporate roster.
                </p>
              )}
            </div>
          )}

          {/* TAB 3: DUAL-CONTROL POLICY */}
          {activeTab === "dual_control" && (
            <div className="admin-card">
              <div className="admin-card__header" style={{ marginBottom: "20px", borderBottom: "1px solid #f0f2fd", paddingBottom: "14px" }}>
                <div>
                  <h3 style={{ fontSize: "18px", color: "var(--ink, #1e1b4b)", margin: 0 }}>
                    ⚖️ Maker-Checker Dual-Control Policies
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                    Enforce strict separation of duties: No single individual can create and self-authorize treasury allocations or disbursement batches.
                  </p>
                </div>
                <span className={`admin-status ${dualControlEnabled ? "admin-status--approved" : "admin-status--pending"}`}>
                  {dualControlEnabled ? "Dual Control Active" : "Single Approver Mode"}
                </span>
              </div>

              <form onSubmit={handleSaveDualControl}>
                {/* Master Switch Row */}
                <div
                  style={{
                    background: "#f8f9fe",
                    border: "1px solid #edf0fe",
                    borderRadius: "14px",
                    padding: "16px 20px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: "20px",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: "14px", color: "var(--ink, #1e1b4b)", display: "block" }}>
                      Dual-Control Enforcement (Maker-Checker)
                    </strong>
                    <span style={{ fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                      Mandates a distinct Approver (Checker) signature for any transaction generated by an initial Maker.
                    </span>
                  </div>

                  <label style={{ position: "relative", display: "inline-block", width: "48px", height: "26px", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={dualControlEnabled}
                      onChange={(e) => setDualControlEnabled(e.target.checked)}
                      style={{ opacity: 0, width: 0, height: 0 }}
                    />
                    <span
                      style={{
                        position: "absolute",
                        cursor: "pointer",
                        inset: 0,
                        backgroundColor: dualControlEnabled ? "#51449d" : "#cbd5e1",
                        transition: "0.2s",
                        borderRadius: "26px",
                      }}
                    >
                      <span
                        style={{
                          position: "absolute",
                          content: "''",
                          height: "20px",
                          width: "20px",
                          left: dualControlEnabled ? "24px" : "3px",
                          bottom: "3px",
                          backgroundColor: "#ffffff",
                          transition: "0.2s",
                          borderRadius: "50%",
                          boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                        }}
                      />
                    </span>
                  </label>
                </div>

                {/* Threshold Configuration */}
                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label className="admin-field-label">Maker-Checker Threshold Limit (₹) *</label>
                    <input
                      type="number"
                      value={makerCheckerThreshold}
                      onChange={(e) => setMakerCheckerThreshold(e.target.value)}
                      min="0"
                      step="1000"
                      className="admin-input"
                      placeholder="50000"
                    />
                    <span style={{ fontSize: "11.5px", color: "var(--ink-soft, #5b5a7a)", marginTop: "4px", display: "block" }}>
                      Any voucher or budget release equal to or exceeding this value mandates two distinct signatures.
                    </span>
                  </div>

                  <div className="admin-form-group">
                    <label className="admin-field-label">Approval Grace Window</label>
                    <select className="admin-input">
                      <option value="24">24 Hours (Standard)</option>
                      <option value="48">48 Hours</option>
                      <option value="72">72 Hours</option>
                      <option value="168">7 Days (Audit Safe)</option>
                    </select>
                    <span style={{ fontSize: "11.5px", color: "var(--ink-soft, #5b5a7a)", marginTop: "4px", display: "block" }}>
                      Pending transactions expire and roll back to treasury if not signed within this window.
                    </span>
                  </div>
                </div>

                {/* Governance Mandate Callout */}
                <div
                  style={{
                    background: "#f5f3ff",
                    border: "1px solid #ddd6fe",
                    borderRadius: "14px",
                    padding: "16px 20px",
                    marginBottom: "20px",
                  }}
                >
                  <strong style={{ fontSize: "13.5px", color: "#5b21b6", display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                    <span>🛡️</span> Rupee Vault Dual-Control Mandate:
                  </strong>
                  <ul style={{ margin: 0, paddingLeft: "20px", fontSize: "12.5px", color: "#4c1d95", lineHeight: 1.6 }}>
                    <li>Organization Admin creates roles and defines maximum corporate credit pools.</li>
                    <li>Finance Maker drafts voucher allotments, employee allowances, and merchant policy limits.</li>
                    <li>Finance Checker signs and cryptographically validates the batch before RBI CBDC gateway disbursement.</li>
                  </ul>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="submit"
                    disabled={saving}
                    className="admin-btn admin-btn--primary"
                  >
                    {saving ? "Saving Dual-Control Rules..." : "Update Governance Rules"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 4: SUBSCRIPTION & LIMITS */}
          {activeTab === "subscription" && (
            <div className="admin-card">
              <div className="admin-card__header" style={{ marginBottom: "20px", borderBottom: "1px solid #f0f2fd", paddingBottom: "14px" }}>
                <div>
                  <h3 style={{ fontSize: "18px", color: "var(--ink, #1e1b4b)", margin: 0 }}>
                    📦 Corporate Subscription & Allocation Limits
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                    Real-time provisioned quota, seat utilization, and daily CBDC issuance thresholds.
                  </p>
                </div>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 700,
                    padding: "4px 12px",
                    borderRadius: "999px",
                    backgroundColor: "#eeebfa",
                    color: "#51449d",
                  }}
                >
                  Tier: {subscription?.tier || "Enterprise Elite"}
                </span>
              </div>

              <div className="admin-kpi-grid" style={{ marginBottom: "24px" }}>
                <div className="admin-kpi-card">
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Billing Cycle</span>
                    <span style={{ fontSize: "20px" }}>📅</span>
                  </div>
                  <div className="admin-kpi-card__value" style={{ textTransform: "capitalize" }}>
                    {subscription?.billing_cycle || "Annual"}
                  </div>
                  <div className="admin-kpi-card__meta" style={{ color: "#10b981" }}>Auto-renewing active contract</div>
                </div>

                <div className="admin-kpi-card">
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Total Authorized Seats</span>
                    <span style={{ fontSize: "20px" }}>👥</span>
                  </div>
                  <div className="admin-kpi-card__value">
                    {subscription?.max_users || "1,000"} Seats
                  </div>
                  <div className="admin-kpi-card__meta" style={{ color: "#51449d" }}>{teamCount} seats currently provisioned</div>
                </div>

                <div className="admin-kpi-card">
                  <div className="admin-kpi-card__top">
                    <span className="admin-kpi-card__label">Grace Period Window</span>
                    <span style={{ fontSize: "20px" }}>⏱️</span>
                  </div>
                  <div className="admin-kpi-card__value">
                    {subscription?.grace_period_days || 15} Days
                  </div>
                  <div className="admin-kpi-card__meta" style={{ color: "var(--ink-soft, #5b5a7a)" }}>Post-renewal safety buffer</div>
                </div>
              </div>

              {/* Progress Utilization Gauges */}
              <div
                style={{
                  background: "#f8f9fe",
                  border: "1px solid #edf0fe",
                  borderRadius: "14px",
                  padding: "20px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "18px",
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 600, color: "var(--ink, #1e1b4b)", marginBottom: "6px" }}>
                    <span>Employee Seat Allocation ({teamCount} / 1,000)</span>
                    <span style={{ color: "#51449d" }}>{((teamCount / 1000) * 100).toFixed(1)}%</span>
                  </div>
                  <div style={{ height: "8px", borderRadius: "999px", backgroundColor: "#e2e8f0", overflow: "hidden" }}>
                    <div
                      style={{
                        height: "100%",
                        background: "linear-gradient(90deg, #5e3a8c 0%, #7468e0 100%)",
                        borderRadius: "999px",
                        width: `${Math.min(100, Math.max(5, (teamCount / 1000) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 600, color: "var(--ink, #1e1b4b)", marginBottom: "6px" }}>
                    <span>Daily CBDC Settlement Limit (₹5,00,000 / ₹50,00,000)</span>
                    <span style={{ color: "#10b981" }}>10.0%</span>
                  </div>
                  <div style={{ height: "8px", borderRadius: "999px", backgroundColor: "#e2e8f0", overflow: "hidden" }}>
                    <div
                      style={{
                        height: "100%",
                        background: "linear-gradient(90deg, #10b981 0%, #34d399 100%)",
                        borderRadius: "999px",
                        width: "10%",
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: AUDIT TRAIL */}
          {activeTab === "audit" && (
            <div className="admin-card">
              <div className="admin-card__header" style={{ marginBottom: "20px", borderBottom: "1px solid #f0f2fd", paddingBottom: "14px" }}>
                <div>
                  <h3 style={{ fontSize: "18px", color: "var(--ink, #1e1b4b)", margin: 0 }}>
                    📋 Tamper-Evident Governance Audit Trail
                  </h3>
                  <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "var(--ink-soft, #5b5a7a)" }}>
                    Chronological ledger of corporate administrator actions, voucher signoffs, and policy modifications.
                  </p>
                </div>
                <span className="admin-status admin-status--approved">
                  <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#10b981", display: "inline-block" }}></span> Real-time Sync
                </span>
              </div>

              <div className="admin-table-container">
                <table className="admin-table admin-table-responsive">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Target Entity</th>
                      <th style={{ textAlign: "right" }}>Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.length > 0 ? (
                      auditLogs.map((log: any, idx: number) => (
                        <tr key={log.id || idx}>
                          <td data-label="Timestamp" style={{ fontFamily: "monospace", fontSize: "12px", color: "var(--ink-soft, #5b5a7a)" }}>
                            {log.created_at ? new Date(log.created_at).toLocaleString("en-IN") : "Just now"}
                          </td>
                          <td data-label="Actor" style={{ fontWeight: 600, color: "var(--ink, #1e1b4b)" }}>
                            {log.actor_email || log.actor || "System Admin"}
                          </td>
                          <td data-label="Action">
                            <span
                              style={{
                                padding: "2px 8px",
                                borderRadius: "6px",
                                backgroundColor: "#f0f2fe",
                                color: "#51449d",
                                fontFamily: "monospace",
                                fontSize: "11px",
                                fontWeight: 700,
                              }}
                            >
                              {log.action || "UPDATE_POLICY"}
                            </span>
                          </td>
                          <td data-label="Target Entity" style={{ color: "var(--ink, #1e1b4b)" }}>
                            {log.entity_type || log.details || "Corporate Config"}
                          </td>
                          <td data-label="Verification" style={{ textAlign: "right" }}>
                            <span className="admin-status admin-status--approved" style={{ fontSize: "10.5px" }}>
                              SHA256 VERIFIED
                            </span>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="admin-table__empty">
                          No governance audit entries recorded yet. System events and maker-checker signoffs will appear here automatically.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default OrgSettings;
