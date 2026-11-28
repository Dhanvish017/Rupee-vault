import { useState, useEffect } from "react";
import {
  fetchOrgSubscription,
  submitSubscriptionRenewalRequest,
} from "../../../../lib/orgadmin";

export default function OrgSubscription() {
  const [subscription, setSubscription] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [reminder, setReminder] = useState<any>(null);
  const [renewalRequests, setRenewalRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Renewal Modal
  const [showModal, setShowModal] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState("Enterprise Plus");
  const [requestedDuration, setRequestedDuration] = useState("12");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadSubscription = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchOrgSubscription();
      setSubscription(res.subscription);
      setUsage(res.usage);
      setReminder(res.reminder);
      setRenewalRequests(res.renewalRequests || []);
    } catch (err) {
      setError((err as Error).message || "Failed to load subscription details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubscription();
  }, []);

  const handleRenewalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setModalFeedback(null);
      await submitSubscriptionRenewalRequest({
        requestedPlan,
        durationMonths: parseInt(requestedDuration, 10),
        notes,
      });
      setModalFeedback({ type: "success", text: "Subscription renewal request submitted successfully. Super Admin will review." });
      setNotes("");
      await loadSubscription();
      setTimeout(() => {
        setShowModal(false);
        setModalFeedback(null);
      }, 2000);
    } catch (err) {
      setModalFeedback({ type: "error", text: (err as Error).message || "Failed to submit request." });
    } finally {
      setSubmitting(false);
    }
  };

  const planName = subscription?.plan_name || "Enterprise Tier";
  const status = (subscription?.status || "active").toUpperCase();
  const expiresAt = subscription?.expires_at ? new Date(subscription.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "N/A";
  const daysLeft = reminder?.daysRemaining ?? 365;

  return (
    <div className="org-subscription">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Subscription & Corporate Plan</h1>
          <p style={{ color: "var(--admin-text-muted, #64748b)", margin: "0.25rem 0 0" }}>
            Monitor corporate plan status, seat limits, service entitlements, and request renewals.
          </p>
        </div>
        <div>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => setShowModal(true)}
          >
            🔄 Request Renewal / Upgrade
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: "0.85rem 1rem", backgroundColor: "#fef2f2", color: "#991b1b", borderRadius: "8px", marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {loading && (
        <div style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>
          Loading corporate subscription details...
        </div>
      )}

      {reminder?.isExpiringSoon && (
        <div
          style={{
            padding: "1rem 1.25rem",
            borderRadius: "8px",
            marginBottom: "1.5rem",
            backgroundColor: "#fffbeb",
            border: "1px solid #fde68a",
            color: "#92400e",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <div>
            <strong>⚠️ Plan Renewal Required:</strong> Your {planName} expires in <strong>{daysLeft} days</strong> ({expiresAt}).
          </div>
          <button
            type="button"
            className="admin-btn admin-btn--primary admin-btn--sm"
            onClick={() => setShowModal(true)}
          >
            Renew Now
          </button>
        </div>
      )}

      {/* Plan Summary Cards */}
      <div className="admin-kpi-grid" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-card">
          <div className="admin-card__label">Current Corporate Tier</div>
          <div className="admin-card__value" style={{ color: "var(--admin-primary, #51449d)", fontSize: "1.6rem" }}>
            {planName}
          </div>
          <div className="admin-card__trend">
            <span
              style={{
                display: "inline-block",
                padding: "0.2rem 0.5rem",
                borderRadius: "4px",
                fontSize: "0.75rem",
                fontWeight: 600,
                backgroundColor: status === "ACTIVE" ? "#ecfdf5" : "#fef2f2",
                color: status === "ACTIVE" ? "#059669" : "#dc2626",
              }}
            >
              {status}
            </span>
          </div>
        </div>

        <div className="admin-card">
          <div className="admin-card__label">Valid Until</div>
          <div className="admin-card__value" style={{ fontSize: "1.4rem" }}>
            {expiresAt}
          </div>
          <div className="admin-card__trend">{daysLeft > 0 ? `${daysLeft} days remaining` : "Renewal due"}</div>
        </div>

        <div className="admin-card">
          <div className="admin-card__label">Active Seat Usage</div>
          <div className="admin-card__value">
            {usage?.currentEmployees || 0} / {usage?.maxEmployees || 500}
          </div>
          <div className="admin-card__trend">
            {Math.round(((usage?.currentEmployees || 0) / (usage?.maxEmployees || 500)) * 100)}% Capacity Utilized
          </div>
        </div>

        <div className="admin-card">
          <div className="admin-card__label">Corporate Policies Active</div>
          <div className="admin-card__value">
            {usage?.currentPolicies || 0} / {usage?.maxPolicies || "Unlimited"}
          </div>
          <div className="admin-card__trend">Maker-Checker Policies</div>
        </div>
      </div>

      {/* Usage vs Limits Detailed Section */}
      <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
        <h3 style={{ margin: "0 0 1rem", fontSize: "1.05rem" }}>Resource Allocation & Entitlements</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1.5rem" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.35rem", fontSize: "0.85rem" }}>
              <span style={{ fontWeight: 500 }}>Employee User Licenses</span>
              <span style={{ color: "#64748b" }}>{usage?.currentEmployees || 0} of {usage?.maxEmployees || 500}</span>
            </div>
            <div style={{ height: "8px", backgroundColor: "#f1f5f9", borderRadius: "4px", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${Math.min(100, ((usage?.currentEmployees || 0) / (usage?.maxEmployees || 500)) * 100)}%`,
                  backgroundColor: "var(--admin-primary, #51449d)",
                }}
              />
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.35rem", fontSize: "0.85rem" }}>
              <span style={{ fontWeight: 500 }}>Departments Allowed</span>
              <span style={{ color: "#64748b" }}>{usage?.currentDepartments || 0} of {usage?.maxDepartments || 50}</span>
            </div>
            <div style={{ height: "8px", backgroundColor: "#f1f5f9", borderRadius: "4px", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${Math.min(100, ((usage?.currentDepartments || 0) / (usage?.maxDepartments || 50)) * 100)}%`,
                  backgroundColor: "#10b981",
                }}
              />
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.35rem", fontSize: "0.85rem" }}>
              <span style={{ fontWeight: 500 }}>Corporate Budget Policies</span>
              <span style={{ color: "#64748b" }}>{usage?.currentPolicies || 0} Policies</span>
            </div>
            <div style={{ height: "8px", backgroundColor: "#f1f5f9", borderRadius: "4px", overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${Math.min(100, ((usage?.currentPolicies || 0) / 20) * 100)}%`,
                  backgroundColor: "#f59e0b",
                }}
              />
            </div>
          </div>
        </div>

        <div style={{ marginTop: "1.5rem", paddingTop: "1.25rem", borderTop: "1px solid #f1f5f9" }}>
          <h4 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>Included Enterprise Tier Features:</h4>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
            {[
              "Dual-control Maker-Checker budget approvals",
              "18 Enterprise services & automated bills",
              "Double-entry policy wallet ledger",
              "Unlimited MCC merchant code tagging",
              "Automated payroll & direct disbursement vouchers",
              "Real-time CSV audit & compliance exports",
              "Dedicated Relationship Manager (24x7 SLA)",
              "Multi-department hierarchical budgeting",
            ].map((feat, idx) => (
              <div key={idx} style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
                <span style={{ color: "#10b981", fontWeight: "bold" }}>✓</span>
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Renewal Requests Table */}
      <div className="admin-card">
        <h3 style={{ margin: "0 0 1rem", fontSize: "1.05rem" }}>Renewal & Plan Upgrade History</h3>
        {renewalRequests.length === 0 ? (
          <p style={{ color: "#64748b", margin: 0, fontSize: "0.9rem" }}>
            No prior renewal requests recorded. Submit a request anytime to modify license limits or extend terms.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ margin: 0, width: "100%" }}>
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th>Requested Tier</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Requested On</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {renewalRequests.map((req) => (
                  <tr key={req.id}>
                    <td data-label="Request ID" style={{ fontWeight: 600 }}>{req.id.slice(0, 8)}...</td>
                    <td data-label="Requested Tier">{req.requested_plan || req.plan_name}</td>
                    <td data-label="Duration">{req.duration_months} Months</td>
                    <td data-label="Status">
                      <span
                        style={{
                          padding: "0.2rem 0.6rem",
                          borderRadius: "4px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          backgroundColor: req.status === "approved" ? "#ecfdf5" : req.status === "rejected" ? "#fef2f2" : "#fffbeb",
                          color: req.status === "approved" ? "#059669" : req.status === "rejected" ? "#dc2626" : "#b45309",
                        }}
                      >
                        {(req.status || "PENDING").toUpperCase()}
                      </span>
                    </td>
                    <td data-label="Requested On">{new Date(req.created_at).toLocaleDateString()}</td>
                    <td data-label="Notes" style={{ color: "#64748b" }}>{req.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Renewal Modal */}
      {showModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "1rem",
          }}
        >
          <div
            className="admin-card"
            style={{
              width: "100%",
              maxWidth: "620px",
              backgroundColor: "#fff",
              borderRadius: "12px",
              padding: "1.5rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.2rem" }}>Request Plan Renewal / Upgrade</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{ background: "none", border: "none", fontSize: "1.5rem", cursor: "pointer", color: "#64748b" }}
              >
                ✕
              </button>
            </div>

            {modalFeedback && (
              <div
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "6px",
                  marginBottom: "1rem",
                  fontSize: "0.85rem",
                  backgroundColor: modalFeedback.type === "success" ? "#ecfdf5" : "#fef2f2",
                  color: modalFeedback.type === "success" ? "#065f46" : "#991b1b",
                }}
              >
                {modalFeedback.text}
              </div>
            )}

            <form onSubmit={handleRenewalSubmit}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
                <div>
                  <label className="admin-field-label">Target Corporate Tier *</label>
                  <select
                    className="admin-input"
                    value={requestedPlan}
                    onChange={(e) => setRequestedPlan(e.target.value)}
                    required
                  >
                    <option value="Enterprise Standard">Enterprise Standard (Up to 100 Employees)</option>
                    <option value="Enterprise Plus">Enterprise Plus (Up to 500 Employees)</option>
                    <option value="Enterprise Unlimited">Enterprise Unlimited (Custom Scale & Dedicated Node)</option>
                  </select>
                </div>

                <div>
                  <label className="admin-field-label">Extension Duration *</label>
                  <select
                    className="admin-input"
                    value={requestedDuration}
                    onChange={(e) => setRequestedDuration(e.target.value)}
                    required
                  >
                    <option value="6">6 Months</option>
                    <option value="12">12 Months (1 Year - Annual Discount)</option>
                    <option value="24">24 Months (2 Years)</option>
                    <option value="36">36 Months (3 Years)</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: "1.25rem" }}>
                <label className="admin-field-label">Additional Requirements / Notes</label>
                <textarea
                  className="admin-input"
                  rows={3}
                  placeholder="Specify seat expansion requirements, API volume increases, or custom invoicing details..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", borderTop: "1px solid #e2e8f0", paddingTop: "1rem" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={() => setShowModal(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={submitting}
                >
                  {submitting ? "Submitting..." : "Submit Renewal Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

