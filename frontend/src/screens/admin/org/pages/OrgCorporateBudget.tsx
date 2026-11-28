import { useState, useEffect } from "react";
import {
  fetchOrgPolicies,
  createOrgPolicy,
  fetchOrgPolicyTimeline,
  approveOrgPolicy,
  rejectOrgPolicy,
  fetchOrgEmployees,
  fetchOrgMerchantCodes,
  fetchOrgWallet,
  type CorporatePolicy,
  type OrgEmployee,
  type OrgMerchant,
  formatINR,
} from "../../../../lib/orgadmin";
import {
  employeeApi,
  type MonitoringScanAttempt,
  type MonitoringTreasuryReturn,
} from "../../../../lib/employee";

type TabStatus =
  | "ALL"
  | "DRAFT"
  | "PENDING_FINANCE_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "FUNDS_ALLOCATED"
  | "ACTIVE"
  | "EXPIRED"
  | "QR_SCANS"
  | "TREASURY_RETURNS";

interface OrgCorporateBudgetProps {
  autoOpenWizard?: boolean;
  onWizardClose?: () => void;
}

export default function OrgCorporateBudget({
  autoOpenWizard = false,
  onWizardClose,
}: OrgCorporateBudgetProps) {
  const [policies, setPolicies] = useState<CorporatePolicy[]>([]);
  const [employees, setEmployees] = useState<OrgEmployee[]>([]);
  const [merchants, setMerchants] = useState<OrgMerchant[]>([]);
  const [wallet, setWallet] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabStatus>("ALL");
  const [monitoringScans, setMonitoringScans] = useState<MonitoringScanAttempt[]>([]);
  const [monitoringReturns, setMonitoringReturns] = useState<MonitoringTreasuryReturn[]>([]);

  // Wizard State
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);

  // Search & Filter within Wizard
  const [empSearch, setEmpSearch] = useState("");
  const [merchantSearch, setMerchantSearch] = useState("");

  // Wizard Form Fields
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [policyName, setPolicyName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedMerchantCodes, setSelectedMerchantCodes] = useState<string[]>([]);
  const [validityOption, setValidityOption] = useState("14 Days");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [currency] = useState("INR");
  const [allocationRupees, setAllocationRupees] = useState("30000");
  const [submitting, setSubmitting] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<{
    policyId: string;
    status: string;
    message: string;
  } | null>(null);

  // Timeline & Finance Action Modals
  const [activeTimeline, setActiveTimeline] = useState<{
    policy: CorporatePolicy;
    employees: any[];
    merchants: any[];
    timeline: any[];
  } | null>(null);
  const [reviewingPolicy, setReviewingPolicy] = useState<CorporatePolicy | null>(null);
  const [reviewComments, setReviewComments] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  const loadAllData = async () => {
    try {
      setLoading(true);
      const [polRes, empRes, mercRes, walRes, scansRes, retRes] = await Promise.all([
        fetchOrgPolicies(),
        fetchOrgEmployees(),
        fetchOrgMerchantCodes(),
        fetchOrgWallet(),
        employeeApi.getOrgMonitoringScans().catch(() => ({ scans: [] })),
        employeeApi.getOrgMonitoringTreasuryReturns().catch(() => ({ returns: [] })),
      ]);
      setPolicies(polRes.policies);
      setEmployees(empRes.employees);
      setMerchants(mercRes.merchants);
      setWallet(walRes.wallet);
      setMonitoringScans(scansRes.scans || []);
      setMonitoringReturns(retRes.returns || []);

      // Pre-populate selections if currently empty
      if (empRes.employees?.length > 0 && selectedEmpIds.length === 0) {
        setSelectedEmpIds(empRes.employees.map((e: OrgEmployee) => e.employee_id || e.id));
      }
      if (mercRes.merchants?.length > 0 && selectedMerchantCodes.length === 0) {
        setSelectedMerchantCodes(mercRes.merchants.map((m: OrgMerchant) => m.merchant_code));
      }
    } catch {
      setPolicies([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAllData();
  }, []);

  useEffect(() => {
    if (autoOpenWizard) {
      resetWizard();
      setShowWizard(true);
    }
  }, [autoOpenWizard]);

  const handleValidityChange = (opt: string) => {
    setValidityOption(opt);
    const start = new Date(startDate || new Date().toISOString().slice(0, 10));
    let daysToAdd = 14;
    if (opt === "7 Days") daysToAdd = 7;
    else if (opt === "14 Days") daysToAdd = 14;
    else if (opt === "1 Month") daysToAdd = 30;
    else if (opt === "3 Months") daysToAdd = 90;
    else return;
    const end = new Date(start);
    end.setDate(end.getDate() + daysToAdd);
    setEndDate(end.toISOString().slice(0, 10));
  };

  const openTimeline = async (policyId: string) => {
    try {
      const data = await fetchOrgPolicyTimeline(policyId);
      setActiveTimeline(data);
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const handleFinanceApprove = async () => {
    if (!reviewingPolicy) return;
    try {
      setActionLoading(true);
      await approveOrgPolicy(reviewingPolicy.id, reviewComments);
      setReviewingPolicy(null);
      setReviewComments("");
      await loadAllData();
      setSuccessNotice({
        policyId: reviewingPolicy.id,
        status: "FUNDS_ALLOCATED",
        message: `Policy ${reviewingPolicy.id} approved by Finance! Funds have been securely allocated and transferred to employee corporate allowances.`,
      });
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleFinanceReject = async () => {
    if (!reviewingPolicy) return;
    if (!rejectionReason) {
      alert("Rejection reason is mandatory.");
      return;
    }
    try {
      setActionLoading(true);
      await rejectOrgPolicy(reviewingPolicy.id, rejectionReason);
      setReviewingPolicy(null);
      setRejectionReason("");
      await loadAllData();
      setSuccessNotice({
        policyId: reviewingPolicy.id,
        status: "REJECTED",
        message: `Policy ${reviewingPolicy.id} has been rejected by Finance. Reserved funds returned to company treasury.`,
      });
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleWizardSubmit = async (isDraft: boolean) => {
    setWizardError(null);
    setSubmitting(true);
    try {
      const reqPaise = Math.round(Number(allocationRupees || 30000) * 100);
      if (!policyName.trim()) {
        throw new Error("Policy Name is required.");
      }
      if (reqPaise <= 0) {
        throw new Error("Requested allocation amount must be greater than zero.");
      }

      // If no employees selected, auto-select all available or fall back
      let activeEmpIds = selectedEmpIds;
      if (activeEmpIds.length === 0 && employees.length > 0) {
        activeEmpIds = employees.map((e) => e.employee_id || e.id);
      }

      // If no merchants selected, auto-select all available
      let activeMercCodes = selectedMerchantCodes;
      if (activeMercCodes.length === 0 && merchants.length > 0) {
        activeMercCodes = merchants.map((m) => m.merchant_code);
      }

      const selectedEmployees = employees.filter((e) =>
        activeEmpIds.includes(e.employee_id || e.id)
      );
      const selectedMercs = merchants.filter((m) =>
        activeMercCodes.includes(m.merchant_code)
      );

      const res = await createOrgPolicy({
        policy_name: policyName.trim(),
        description: description.trim(),
        currency,
        requested_amount_paise: reqPaise,
        validity_option: validityOption,
        start_date: startDate,
        end_date: endDate,
        expiry_date: endDate,
        // Limits are no longer entered in the wizard; retain the previous
        // defaults so downstream policy views keep showing valid values.
        daily_spending_limit_paise: 1_000_000,
        per_tx_limit_paise: 1_500_000,
        employees: selectedEmployees,
        employee_ids: activeEmpIds,
        merchants: selectedMercs,
        merchant_codes: activeMercCodes,
        is_draft: isDraft,
      });

      setShowWizard(false);
      if (onWizardClose) onWizardClose();
      resetWizard();
      await loadAllData();
      setSuccessNotice({
        policyId: res.policyId,
        status: res.status,
        message: isDraft
          ? `Draft policy ${res.policyId} saved.`
          : `Policy ${res.policyId} submitted successfully for Finance authorization!`,
      });
    } catch (e) {
      setWizardError((e as Error).message || "Failed to create policy");
    } finally {
      setSubmitting(false);
    }
  };

  const resetWizard = () => {
    setWizardStep(1);
    setSelectedEmpIds(employees.map((e) => e.employee_id || e.id));
    setPolicyName("");
    setDescription("");
    setSelectedMerchantCodes(merchants.map((m) => m.merchant_code));
    setAllocationRupees("30000");
    setWizardError(null);
    setEmpSearch("");
    setMerchantSearch("");
  };

  const closeWizard = () => {
    setShowWizard(false);
    if (onWizardClose) onWizardClose();
  };

  const filtered = policies.filter((p) => {
    if (activeTab === "ALL") return true;
    return p.status === activeTab;
  });

  // Never fabricate a wallet balance; show an explicit unavailable state instead.
  const availableBalance = wallet?.available_paise;
  const availableBalanceLabel =
    availableBalance === undefined || availableBalance === null
      ? "Unavailable"
      : formatINR(availableBalance);

  const filteredEmployees = employees.filter((e) => {
    if (!empSearch.trim()) return true;
    const q = empSearch.toLowerCase();
    return (
      e.name?.toLowerCase().includes(q) ||
      e.employee_id?.toLowerCase().includes(q) ||
      e.email?.toLowerCase().includes(q) ||
      e.designation?.toLowerCase().includes(q) ||
      e.department_name?.toLowerCase().includes(q)
    );
  });

  const filteredMerchants = merchants.filter((m) => {
    if (!merchantSearch.trim()) return true;
    const q = merchantSearch.toLowerCase();
    return (
      m.merchant_name?.toLowerCase().includes(q) ||
      m.merchant_code?.toLowerCase().includes(q) ||
      m.category?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="org-corporate-budget">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Corporate Budget & Policy Management</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => {
            resetWizard();
            setShowWizard(true);
          }}
        >
          ➕ Create Budget Policy
        </button>
      </div>

      {/* Mandatory Governance Alert */}
      <div
        className="admin-card"
        style={{ marginBottom: "1.5rem", background: "#f8fafc", borderLeft: "4px solid #4f46e5" }}
      >
        <div style={{ fontSize: 13, lineHeight: 1.6, color: "#334155" }}>
          ⚖️ <strong>Dual-Control Maker-Checker Workflow:</strong> Organization Admin can create and
          submit policies for approval. Organization Admin cannot approve policies or directly
          allocate money. <strong>Finance Team authorization is mandatory before any fund allocation occurs.</strong>
        </div>
      </div>

      {/* Success Notification Banner */}
      {successNotice && (
        <div
          className="admin-card"
          style={{
            marginBottom: "1.5rem",
            background: "#ecfdf5",
            border: "1px solid #6ee7b7",
            borderRadius: 10,
            padding: "14px 18px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 22 }}>🎉</span>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ color: "#065f46", fontSize: 14 }}>{successNotice.message}</strong>
                <span
                  style={{
                    background: "#d1fae5",
                    color: "#065f46",
                    padding: "2px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    fontFamily: "monospace",
                  }}
                >
                  {successNotice.policyId}
                </span>
              </div>
              <div style={{ fontSize: 12, color: "#047857", marginTop: 2 }}>
                Status: <strong>{successNotice.status.replace(/_/g, " ")}</strong>. Dual-control workflow is active.
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              style={{ fontSize: 12, padding: "6px 12px" }}
              onClick={() => openTimeline(successNotice.policyId)}
            >
              📜 View Timeline
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              style={{ fontSize: 12, padding: "6px 12px" }}
              onClick={() => setSuccessNotice(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div
        style={{
          display: "flex",
          gap: 8,
          borderBottom: "2px solid #e2e8f0",
          marginBottom: "1.5rem",
          overflowX: "auto",
        }}
      >
        {[
          { id: "ALL", label: `All (${policies.length})` },
          { id: "PENDING_FINANCE_APPROVAL", label: "Pending Approval" },
          { id: "FUNDS_ALLOCATED", label: "Funds Allocated" },
          { id: "ACTIVE", label: "Active" },
          { id: "REJECTED", label: "Rejected" },
          { id: "DRAFT", label: "Draft" },
          { id: "QR_SCANS", label: `QR Scan Activity (${monitoringScans.length})` },
          { id: "TREASURY_RETURNS", label: `Treasury Returns (${monitoringReturns.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as TabStatus)}
            style={{
              background: "none",
              border: "none",
              padding: "8px 14px",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              borderBottom: activeTab === t.id ? "3px solid #4f46e5" : "3px solid transparent",
              color: activeTab === t.id ? "#4f46e5" : "#64748b",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Monitoring Scans Tab */}
      {activeTab === "QR_SCANS" && (
        <div className="admin-card">
          <h3>Real-time Employee QR Scan Audit Log</h3>
          <p className="admin-card__sub">
            Audit feed of verified merchant attempts, geolocation markers, MCC categories, and rejection security logs.
          </p>
          {monitoringScans.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
              No QR scan attempts recorded yet.
            </div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Scan Time</th>
                    <th>Employee</th>
                    <th>Merchant</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Reason / Details</th>
                  </tr>
                </thead>
                <tbody>
                  {monitoringScans.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Scan Time" style={{ fontSize: 12, color: "#64748b" }}>
                        {new Date(s.scanned_at).toLocaleString("en-IN")}
                      </td>
                      <td data-label="Employee">
                        <strong>{s.employee_name}</strong>
                      </td>
                      <td data-label="Merchant">
                        <strong>{s.merchant_name || "Verified Terminal"}</strong>
                        <div style={{ fontSize: 11, color: "#64748b" }}>
                          Code: {s.merchant_code || "N/A"} · Category: {s.category || "General"}
                        </div>
                      </td>
                      <td data-label="Amount" style={{ fontWeight: 700 }}>{formatINR(s.amount_paise)}</td>
                      <td data-label="Status">
                        <span
                          style={{
                            background: s.scan_status === "APPROVED" ? "#d1fae5" : "#fee2e2",
                            color: s.scan_status === "APPROVED" ? "#065f46" : "#991b1b",
                            padding: "2px 8px",
                            borderRadius: 10,
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          {s.scan_status}
                        </span>
                      </td>
                      <td data-label="Reason / Details" style={{ fontSize: 12, color: "#475569" }}>
                        {s.rejection_reason || `Payment: ${s.payment_status}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Treasury Returns Tab */}
      {activeTab === "TREASURY_RETURNS" && (
        <div className="admin-card">
          <h3>Automated Policy Expiry Treasury Returns</h3>
          <p className="admin-card__sub">
            Claw-back ledger entries of unspent allowances returned from expired policies back into company liquid balance.
          </p>
          {monitoringReturns.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
              No treasury claw-back returns triggered yet.
            </div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Processed Date</th>
                    <th>Policy</th>
                    <th>Employee</th>
                    <th>Clawed-Back Amount</th>
                    <th>Reference</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {monitoringReturns.map((r) => (
                    <tr key={r.id}>
                      <td data-label="Processed Date" style={{ fontSize: 12, color: "#64748b" }}>
                        {new Date(r.processed_at).toLocaleString("en-IN")}
                      </td>
                      <td data-label="Policy" style={{ fontFamily: "monospace", fontWeight: 700, color: "#4f46e5" }}>
                        {r.policy_name}
                      </td>
                      <td data-label="Employee">{r.employee_name}</td>
                      <td data-label="Clawed-Back Amount" style={{ fontWeight: 700, color: "#10b981" }}>
                        +{formatINR(r.unused_returned_paise)}
                      </td>
                      <td data-label="Reference" style={{ fontWeight: 600, fontSize: 12 }}>{r.return_reference}</td>
                      <td data-label="Status">
                        <span
                          style={{
                            background: "#d1fae5",
                            color: "#065f46",
                            padding: "2px 8px",
                            borderRadius: 10,
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          {r.return_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Policies List Tab */}
      {activeTab !== "QR_SCANS" && activeTab !== "TREASURY_RETURNS" && (
        <div className="admin-card">
          {loading ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
              Loading corporate policies…
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3rem", color: "#64748b" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>📜</div>
              <h4>No Corporate Budget Policies Found</h4>
              <p style={{ fontSize: 13, marginTop: 4, marginBottom: 16 }}>
                Create a budget policy to assign designated corporate allowances to eligible employees.
              </p>
              <button
                type="button"
                className="admin-btn admin-btn--primary"
                onClick={() => {
                  resetWizard();
                  setShowWizard(true);
                }}
              >
                ➕ Create First Budget Policy
              </button>
            </div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ padding: "12px 16px" }}>Policy ID</th>
                    <th style={{ padding: "12px 16px" }}>Policy Name</th>
                    <th style={{ padding: "12px 16px" }}>Type</th>
                    <th style={{ padding: "12px 16px" }}>Requested</th>
                    <th style={{ padding: "12px 16px" }}>Allocated</th>
                    <th style={{ padding: "12px 16px" }}>Validity</th>
                    <th style={{ padding: "12px 16px" }}>Status</th>
                    <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((pol) => {
                    const isPending = pol.status === "PENDING_FINANCE_APPROVAL";
                    const isAllocated = pol.status === "FUNDS_ALLOCATED" || pol.status === "ACTIVE";
                    return (
                      <tr key={pol.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td
                          data-label="Policy ID"
                          style={{
                            padding: "12px 16px",
                            fontFamily: "monospace",
                            fontWeight: 700,
                            color: "#4f46e5",
                          }}
                        >
                          {pol.id}
                        </td>
                        <td
                          data-label="Policy Name"
                          style={{ padding: "12px 16px", fontWeight: 600, color: "#1e293b" }}
                        >
                          <div>{pol.policy_name}</div>
                          <div style={{ fontSize: 11, color: "#64748b" }}>
                            {pol.employee_count || 1} Employees · {pol.merchant_count || 1} Merchants
                          </div>
                        </td>
                        <td data-label="Type" style={{ padding: "12px 16px" }}>
                          <span
                            style={{
                              background: "#f1f5f9",
                              padding: "2px 8px",
                              borderRadius: 6,
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          >
                            {pol.policy_type}
                          </span>
                        </td>
                        <td data-label="Requested" style={{ padding: "12px 16px", fontWeight: 600 }}>
                          {formatINR(pol.requested_amount_paise)}
                        </td>
                        <td
                          data-label="Allocated"
                          style={{
                            padding: "12px 16px",
                            fontWeight: 700,
                            color: isAllocated ? "#10b981" : "#64748b",
                          }}
                        >
                          {formatINR(pol.allocated_amount_paise || 0)}
                        </td>
                        <td
                          data-label="Validity"
                          style={{ padding: "12px 16px", fontSize: 12, color: "#64748b" }}
                        >
                          <div>
                            {pol.start_date} to {pol.expiry_date}
                          </div>
                          <div style={{ fontSize: 10, color: "#4f46e5" }}>({pol.validity_option})</div>
                        </td>
                        <td data-label="Status" style={{ padding: "12px 16px" }}>
                          <span
                            style={{
                              background: isAllocated
                                ? "#d1fae5"
                                : isPending
                                  ? "#fef3c7"
                                  : pol.status === "REJECTED"
                                    ? "#fee2e2"
                                    : "#f1f5f9",
                              color: isAllocated
                                ? "#065f46"
                                : isPending
                                  ? "#92400e"
                                  : pol.status === "REJECTED"
                                    ? "#991b1b"
                                    : "#475569",
                              padding: "3px 10px",
                              borderRadius: 12,
                              fontSize: "0.78rem",
                              fontWeight: 700,
                              textTransform: "uppercase",
                            }}
                          >
                            {pol.status.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td
                          data-label="Actions"
                          style={{ padding: "12px 16px", textAlign: "right" }}
                        >
                          <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                            <button
                              type="button"
                              className="admin-btn admin-btn--secondary"
                              style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                              onClick={() => openTimeline(pol.id)}
                            >
                              Timeline
                            </button>
                            {isPending && (
                              <button
                                type="button"
                                className="admin-btn admin-btn--primary"
                                style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                                onClick={() => {
                                  setReviewingPolicy(pol);
                                  setReviewComments("");
                                  setRejectionReason("");
                                }}
                              >
                                Finance Review
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4-Step Policy Creation Wizard Modal */}
      {showWizard && (
        <div className="admin-modal-overlay" onClick={closeWizard}>
          <div
            className="admin-modal"
            style={{ maxWidth: 780, maxHeight: "90vh", display: "flex", flexDirection: "column" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>⚖️ Create Corporate Budget Policy</h3>
                <span style={{ fontSize: 12, color: "#64748b" }}>
                  Dual-Control Maker Workflow · Organization Admin
                </span>
              </div>
              <span
                style={{
                  fontSize: 12,
                  color: "#4f46e5",
                  fontWeight: 700,
                  background: "#e0e7ff",
                  padding: "4px 10px",
                  borderRadius: 12,
                }}
              >
                Step {wizardStep} of 4
              </span>
            </div>

            {/* Stepper Indicator */}
            <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
              {[
                { s: 1, title: "1. Select Employees" },
                { s: 2, title: "2. Select Merchants" },
                { s: 3, title: "3. Budget & Validity" },
                { s: 4, title: "4. Review & Submit" },
              ].map((step) => (
                <div
                  key={step.s}
                  style={{
                    flex: 1,
                    padding: "8px 6px",
                    borderRadius: 8,
                    background:
                      wizardStep === step.s
                        ? "#4f46e5"
                        : wizardStep > step.s
                          ? "#e0e7ff"
                          : "#f1f5f9",
                    color:
                      wizardStep === step.s
                        ? "#ffffff"
                        : wizardStep > step.s
                          ? "#4338ca"
                          : "#64748b",
                    fontSize: 11,
                    fontWeight: 700,
                    textAlign: "center",
                  }}
                >
                  {step.title}
                </div>
              ))}
            </div>

            {wizardError && (
              <div className="callout callout--warn" style={{ marginBottom: 14 }}>
                <strong>Error:</strong> {wizardError}
              </div>
            )}

            {/* STEP 1: Select Employees */}
            {wizardStep === 1 && (
              <div style={{ overflowY: "auto", paddingRight: 4 }}>
                <div className="admin-field" style={{ marginBottom: 12 }}>
                  <label>Policy Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. Q2 Leadership Travel & Hospitality"
                    value={policyName}
                    onChange={(e) => setPolicyName(e.target.value)}
                  />
                  {!policyName.trim() && (
                    <span style={{ fontSize: 11, color: "#ef4444", marginTop: 2, display: "block" }}>
                      * Policy Name is required
                    </span>
                  )}
                </div>

                <div className="admin-field" style={{ marginBottom: 12 }}>
                  <label>Description (optional)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="Purpose or objective of budget allocation"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                    marginTop: 8,
                  }}
                >
                  <label style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>
                    Select Eligible Employees ({selectedEmpIds.length} of {employees.length} selected):
                  </label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() =>
                        setSelectedEmpIds(employees.map((e) => e.employee_id || e.id))
                      }
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() => setSelectedEmpIds([])}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: 8 }}>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="🔍 Search employees by name, ID, department..."
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    style={{ fontSize: 12, padding: "6px 10px" }}
                  />
                </div>

                <div
                  style={{
                    maxHeight: 180,
                    overflowY: "auto",
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: 4,
                  }}
                >
                  {employees.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
                      ℹ️ No employees registered in the directory yet. The policy will automatically assign to the company corporate allowance pool.
                    </div>
                  ) : filteredEmployees.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
                      No employees match "{empSearch}".
                    </div>
                  ) : (
                    filteredEmployees.map((emp) => {
                      const empKey = emp.employee_id || emp.id;
                      const checked = selectedEmpIds.includes(empKey);
                      return (
                        <label
                          key={emp.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "6px 10px",
                            borderBottom: "1px solid #f1f5f9",
                            cursor: "pointer",
                            background: checked ? "#f0f2fe" : "transparent",
                            borderRadius: 6,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedEmpIds((prev) =>
                                prev.includes(empKey)
                                  ? prev.filter((k) => k !== empKey)
                                  : [...prev, empKey]
                              );
                            }}
                          />
                          <div style={{ flex: 1, fontSize: 12 }}>
                            <strong>{emp.name}</strong> ({emp.employee_id}) ·{" "}
                            <span style={{ color: "#64748b" }}>
                              {emp.department_name} - {emp.designation}
                            </span>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 18,
                  }}
                >
                  <button
                    type="button"
                    className="admin-btn admin-btn--secondary"
                    onClick={closeWizard}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn--primary"
                    disabled={!policyName.trim()}
                    onClick={() => {
                      if (selectedEmpIds.length === 0 && employees.length > 0) {
                        setSelectedEmpIds(employees.map((e) => e.employee_id || e.id));
                      }
                      setWizardStep(2);
                    }}
                  >
                    Next: Select Merchants →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: Select Merchants */}
            {wizardStep === 2 && (
              <div style={{ overflowY: "auto", paddingRight: 4 }}>
                <p style={{ fontSize: 13, color: "#64748b", marginBottom: 8 }}>
                  Choose verified merchant terminals where employee corporate allowances can be charged:
                </p>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <label style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>
                    Permitted Merchant Terminals ({selectedMerchantCodes.length} of {merchants.length} selected):
                  </label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() =>
                        setSelectedMerchantCodes(merchants.map((m) => m.merchant_code))
                      }
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() => setSelectedMerchantCodes([])}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: 8 }}>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="🔍 Search merchants by name, MCC code, category..."
                    value={merchantSearch}
                    onChange={(e) => setMerchantSearch(e.target.value)}
                    style={{ fontSize: 12, padding: "6px 10px" }}
                  />
                </div>

                <div
                  style={{
                    maxHeight: 220,
                    overflowY: "auto",
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: 4,
                    marginBottom: 12,
                  }}
                >
                  {merchants.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
                      ℹ️ All verified standard merchant terminals will be permitted.
                    </div>
                  ) : filteredMerchants.length === 0 ? (
                    <div style={{ padding: "16px", textAlign: "center", color: "#64748b", fontSize: 12 }}>
                      No merchants match "{merchantSearch}".
                    </div>
                  ) : (
                    filteredMerchants.map((m) => {
                      const checked = selectedMerchantCodes.includes(m.merchant_code);
                      return (
                        <label
                          key={m.id || m.merchant_code}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "8px 10px",
                            borderBottom: "1px solid #f1f5f9",
                            cursor: "pointer",
                            background: checked ? "#f0f2fe" : "transparent",
                            borderRadius: 6,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedMerchantCodes((prev) =>
                                prev.includes(m.merchant_code)
                                  ? prev.filter((c) => c !== m.merchant_code)
                                  : [...prev, m.merchant_code]
                              );
                            }}
                          />
                          <div style={{ flex: 1, fontSize: 12 }}>
                            <strong>{m.merchant_name}</strong>
                            <div style={{ color: "#64748b" }}>
                              MCC Code: {m.merchant_code} · Category: {m.category}
                            </div>
                          </div>
                          <span style={{ fontSize: 11, color: "#10b981", fontWeight: 700 }}>
                            ✓ Verified
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    marginTop: 18,
                  }}
                >
                  <button
                    type="button"
                    className="admin-btn admin-btn--secondary"
                    onClick={() => setWizardStep(1)}
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn--primary"
                    onClick={() => {
                      if (selectedMerchantCodes.length === 0 && merchants.length > 0) {
                        setSelectedMerchantCodes(merchants.map((m) => m.merchant_code));
                      }
                      setWizardStep(3);
                    }}
                  >
                    Next: Budget & Validity →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Budget and Validity */}
            {wizardStep === 3 && (
              <div style={{ overflowY: "auto", paddingRight: 4 }}>
                <div
                  style={{
                    background: "#f8fafc",
                    padding: 12,
                    borderRadius: 8,
                    border: "1px solid #e2e8f0",
                    marginBottom: 14,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>
                      AVAILABLE COMPANY LIQUID FUNDS
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "#10b981", marginTop: 2 }}>
                      {availableBalanceLabel}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600 }}>
                    Treasury Double-Entry Governance
                  </div>
                </div>

                <div className="admin-field" style={{ marginBottom: 14 }}>
                  <label>Requested Allocation Amount (₹) *</label>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    {["10000", "25000", "50000", "100000", "250000"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="admin-btn admin-btn--secondary"
                        style={{
                          fontSize: 11,
                          padding: "4px 8px",
                          background: allocationRupees === preset ? "#e0e7ff" : undefined,
                          borderColor: allocationRupees === preset ? "#4f46e5" : undefined,
                          color: allocationRupees === preset ? "#4338ca" : undefined,
                        }}
                        onClick={() => setAllocationRupees(preset)}
                      >
                        ₹{Number(preset).toLocaleString("en-IN")}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    className="admin-input"
                    required
                    min={1}
                    value={allocationRupees}
                    onChange={(e) => setAllocationRupees(e.target.value)}
                  />
                  {Number(allocationRupees) <= 0 && (
                    <span style={{ fontSize: 11, color: "#ef4444", marginTop: 2, display: "block" }}>
                      * Allocation amount must be greater than zero
                    </span>
                  )}
                </div>

                <div className="admin-form-grid" style={{ marginBottom: 12 }}>
                  <div className="admin-field">
                    <label>Validity Duration</label>
                    <select
                      className="admin-input"
                      value={validityOption}
                      onChange={(e) => handleValidityChange(e.target.value)}
                    >
                      <option value="7 Days">7 Days</option>
                      <option value="14 Days">14 Days</option>
                      <option value="1 Month">1 Month (30 Days)</option>
                      <option value="3 Months">3 Months (90 Days)</option>
                      <option value="Custom Date Range">Custom Date Range</option>
                    </select>
                  </div>
                  <div className="admin-field">
                    <label>Start Date</label>
                    <input
                      type="date"
                      className="admin-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="admin-field" style={{ marginBottom: 12 }}>
                  <label>Expiry Date</label>
                  <input
                    type="date"
                    className="admin-input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    marginTop: 18,
                  }}
                >
                  <button
                    type="button"
                    className="admin-btn admin-btn--secondary"
                    onClick={() => setWizardStep(2)}
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn--primary"
                    disabled={!allocationRupees || Number(allocationRupees) <= 0}
                    onClick={() => setWizardStep(4)}
                  >
                    Next: Review & Submit →
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: Review and Submit */}
            {wizardStep === 4 && (
              <div style={{ overflowY: "auto", paddingRight: 4 }}>
                <div
                  style={{
                    background: "#f8fafc",
                    padding: 16,
                    borderRadius: 10,
                    border: "1px solid #e2e8f0",
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 12,
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700 }}>POLICY NAME</div>
                      <div style={{ fontWeight: 700, color: "#1e293b", marginTop: 2 }}>{policyName}</div>
                    </div>
                    <div>
                      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700 }}>REQUESTED AMOUNT</div>
                      <div style={{ fontWeight: 700, color: "#10b981", fontSize: 18, marginTop: 2 }}>
                        {formatINR(Number(allocationRupees || 0) * 100)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700 }}>ASSIGNED BENEFICIARIES</div>
                      <div style={{ fontWeight: 600, color: "#4f46e5", marginTop: 2 }}>
                        {selectedEmpIds.length > 0 ? selectedEmpIds.length : employees.length || 1} Employees Selected
                      </div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>
                        ~{formatINR(Math.floor((Number(allocationRupees || 0) * 100) / Math.max(1, selectedEmpIds.length || employees.length || 1)))} per employee
                      </div>
                    </div>
                    <div>
                      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700 }}>APPROVED MERCHANTS</div>
                      <div style={{ fontWeight: 600, color: "#4f46e5", marginTop: 2 }}>
                        {selectedMerchantCodes.length > 0 ? selectedMerchantCodes.length : merchants.length || 2} Terminals Allowed
                      </div>
                    </div>
                    <div>
                      <div style={{ color: "#64748b", fontSize: 11, fontWeight: 700 }}>VALIDITY WINDOW</div>
                      <div style={{ color: "#1e293b", marginTop: 2, fontSize: 12 }}>
                        {startDate} to {endDate} ({validityOption})
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    fontSize: 12,
                    color: "#334155",
                    background: "#f1f5f9",
                    padding: "10px 14px",
                    borderRadius: 8,
                    marginBottom: 16,
                    lineHeight: 1.5,
                  }}
                >
                  ⚖️ <strong>Dual-Control Maker Notice:</strong> Submitting will record this policy as{" "}
                  <strong style={{ color: "#b45309" }}>PENDING FINANCE APPROVAL</strong> and notify Finance Team members. No company treasury funds will be disbursed until Finance approves.
                </div>

                {wizardError && (
                  <div className="callout callout--warn" style={{ marginBottom: 14 }}>
                    <strong>Submission Failed:</strong> {wizardError}
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn--secondary"
                    disabled={submitting}
                    onClick={() => setWizardStep(3)}
                  >
                    ← Back
                  </button>
                  <div style={{ display: "flex", gap: 10 }}>
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary"
                      disabled={submitting}
                      onClick={() => handleWizardSubmit(true)}
                    >
                      {submitting ? "Saving…" : "Save Draft"}
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn--primary"
                      disabled={submitting}
                      onClick={() => handleWizardSubmit(false)}
                    >
                      {submitting ? "Submitting Policy…" : "Submit for Finance Approval"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Timeline Modal */}
      {activeTimeline && (
        <div className="admin-modal-overlay" onClick={() => setActiveTimeline(null)}>
          <div className="admin-modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <h3>📜 Policy Timeline & Audit Record</h3>
            <p className="admin-modal__sub">
              {activeTimeline.policy.policy_name} ({activeTimeline.policy.id})
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
              {activeTimeline.timeline.map((item, idx) => (
                <div key={idx} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <span style={{ fontSize: 18, color: "#4f46e5" }}>●</span>
                  <div
                    style={{
                      flex: 1,
                      background: "#f8fafc",
                      padding: 10,
                      borderRadius: 8,
                      border: "1px solid #e2e8f0",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <strong style={{ color: "#1e293b" }}>{item.event}</strong>
                      <span style={{ color: "#64748b" }}>
                        {new Date(item.created_at).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {item.actor && (
                      <div style={{ fontSize: 11, color: "#4f46e5", marginTop: 2 }}>
                        Actor: {item.actor}
                      </div>
                    )}
                    {item.comments && (
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
                        {item.comments}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="admin-btn admin-btn--secondary"
                onClick={() => setActiveTimeline(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Finance Review Action Modal */}
      {reviewingPolicy && (
        <div className="admin-modal-overlay" onClick={() => setReviewingPolicy(null)}>
          <div className="admin-modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <h3>🛡️ Finance Review & Fund Allocation</h3>
            <p className="admin-modal__sub">
              {reviewingPolicy.policy_name} ({reviewingPolicy.id})
            </p>

            <div
              style={{
                background: "#f8fafc",
                padding: 14,
                borderRadius: 10,
                border: "1px solid #e2e8f0",
                marginBottom: 16,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: "#64748b" }}>REQUESTED AMOUNT:</span>
                <strong style={{ fontSize: 16, color: "#1e293b" }}>
                  {formatINR(reviewingPolicy.requested_amount_paise)}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: 12, color: "#64748b" }}>COMPANY AVAILABLE BALANCE:</span>
                <strong style={{ fontSize: 14, color: "#10b981" }}>{availableBalanceLabel}</strong>
              </div>
            </div>

            <div className="admin-field" style={{ marginBottom: 14 }}>
              <label>Finance Review Comments (Optional for Approval)</label>
              <textarea
                className="admin-input"
                rows={2}
                placeholder="e.g. Approved per Q2 travel guidelines"
                value={reviewComments}
                onChange={(e) => setReviewComments(e.target.value)}
              />
            </div>

            <div className="admin-field" style={{ marginBottom: 16 }}>
              <label>Rejection Reason (Mandatory if Rejecting)</label>
              <input
                type="text"
                className="admin-input"
                placeholder="Reason for declining allocation"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
              <button
                type="button"
                className="admin-btn"
                style={{ background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" }}
                disabled={actionLoading}
                onClick={handleFinanceReject}
              >
                Reject Policy
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--primary"
                disabled={actionLoading}
                onClick={handleFinanceApprove}
              >
                {actionLoading ? "Executing Allocation…" : "Approve & Allocate Funds"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
