import { useState, useEffect, useCallback } from "react";
import {
  fetchOrgSubscriptions,
  fetchSubscriptionPlans,
  renewSubscription,
  changeSubscriptionPlan,
  type OrgSubscriptionRecord,
  type SubscriptionPlanRecord,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

export default function AdminSubscriptions() {
  const [subscriptions, setSubscriptions] = useState<OrgSubscriptionRecord[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Change Plan Modal
  const [changingSub, setChangingSub] = useState<OrgSubscriptionRecord | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [selectedCycle, setSelectedCycle] = useState<"monthly" | "annual">("monthly");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [subsRes, plansRes] = await Promise.all([
        fetchOrgSubscriptions(),
        fetchSubscriptionPlans(),
      ]);
      setSubscriptions(subsRes.subscriptions);
      setPlans(plansRes.plans);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRenew = async (sub: OrgSubscriptionRecord, months = 1) => {
    if (!confirm(`Renew subscription for ${sub.company_name} by ${months} month(s)?`)) return;
    setBusyId(sub.id);
    setActionError(null);
    try {
      await renewSubscription(sub.id, months);
      await loadData();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleChangePlanSubmit = async () => {
    if (!changingSub || !selectedPlanId) return;
    setBusyId(changingSub.id);
    setActionError(null);
    try {
      await changeSubscriptionPlan(changingSub.id, selectedPlanId, selectedCycle);
      await loadData();
      setChangingSub(null);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const statusBadge = (status: string) => {
    const map: Record<string, { bg: string; color: string }> = {
      active: { bg: "#d1fae5", color: "#065f46" },
      trial: { bg: "#ede9fe", color: "#5b21b6" },
      renewal_due: { bg: "#fef3c7", color: "#92400e" },
      expired: { bg: "#fee2e2", color: "#991b1b" },
      suspended: { bg: "#fee2e2", color: "#991b1b" },
      cancelled: { bg: "#f1f5f9", color: "#64748b" },
    };
    const s = map[status] || { bg: "#f1f5f9", color: "#64748b" };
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
        {status.replace(/_/g, " ")}
      </span>
    );
  };

  const filtered = subscriptions.filter((sub) => {
    if (filter !== "all" && sub.status !== filter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return sub.company_name.toLowerCase().includes(q) || sub.plan_name.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="admin-subscriptions">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Organization Subscriptions</h1>
        </div>
      </div>

      {error && (
        <LoadError
          label="Unable to load subscriptions"
          message={error}
          onRetry={() => void loadData()}
        />
      )}
      {actionError && !changingSub && (
        <LoadError
          label="Subscription update failed"
          message={actionError}
          onRetry={() => setActionError(null)}
          retryLabel="Dismiss"
        />
      )}

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {[
              { id: "all", label: "All Subscriptions" },
              { id: "active", label: "Active" },
              { id: "trial", label: "Trial" },
              { id: "renewal_due", label: "Renewal Due" },
              { id: "expired", label: "Expired" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`admin-btn ${filter === tab.id ? "admin-btn--primary" : "admin-btn--secondary"}`}
                style={{ fontSize: "0.85rem", padding: "0.4rem 0.8rem" }}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ minWidth: 260 }}>
            <input
              type="text"
              className="admin-input"
              placeholder="Search by company or plan name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading subscriptions…</div>
        ) : filtered.length === 0 && !error ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No subscriptions found.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Organization</th>
                  <th style={{ padding: "12px 16px" }}>Current Plan</th>
                  <th style={{ padding: "12px 16px" }}>Billing Cycle</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Start Date</th>
                  <th style={{ padding: "12px 16px" }}>Expiry Date</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((sub) => (
                  <tr key={sub.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Organization" style={{ padding: "12px 16px", fontWeight: 600 }}>{sub.company_name}</td>
                    <td data-label="Current Plan" style={{ padding: "12px 16px" }}>{sub.plan_name}</td>
                    <td data-label="Billing Cycle" style={{ padding: "12px 16px", textTransform: "capitalize", fontSize: "0.85rem" }}>
                      {sub.billing_cycle}
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>{statusBadge(sub.status)}</td>
                    <td data-label="Start Date" style={{ padding: "12px 16px", fontSize: "0.85rem" }}>
                      {new Date(sub.start_date).toLocaleDateString()}
                    </td>
                    <td data-label="Expiry Date" style={{ padding: "12px 16px", fontSize: "0.85rem" }}>
                      {new Date(sub.expiry_date).toLocaleDateString()}
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          disabled={busyId === sub.id}
                          onClick={() => {
                            setActionError(null);
                            setChangingSub(sub);
                            setSelectedPlanId(sub.plan_id);
                            setSelectedCycle(sub.billing_cycle);
                          }}
                        >
                          Change Plan
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn--primary"
                          style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                          disabled={busyId === sub.id}
                          onClick={() => handleRenew(sub, 1)}
                        >
                          Renew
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

      {/* Change Plan Modal */}
      {changingSub && (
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
          <div className="admin-card" style={{ maxWidth: 480, width: "90%", padding: "2rem" }}>
            <h3 style={{ marginBottom: "0.5rem" }}>Change Subscription Plan</h3>
            <p style={{ color: "#475569", fontSize: "0.9rem", marginBottom: "1.5rem" }}>
              Switch plan for <strong>{changingSub.company_name}</strong>
            </p>

            {actionError && (
              <LoadError
                label="Subscription update failed"
                message={actionError}
                onRetry={() => setActionError(null)}
                retryLabel="Dismiss"
              />
            )}

            <div className="admin-field" style={{ marginBottom: "1rem" }}>
              <label>Select New Plan</label>
              <select
                className="admin-input"
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.monthly_price_paise === 0 ? "Free" : `₹${p.monthly_price_paise / 100}/mo`})
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-field" style={{ marginBottom: "1.5rem" }}>
              <label>Billing Cycle</label>
              <select
                className="admin-input"
                value={selectedCycle}
                onChange={(e) => setSelectedCycle(e.target.value as "monthly" | "annual")}
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
              <button
                type="button"
                className="admin-btn admin-btn--secondary"
                onClick={() => setChangingSub(null)}
                disabled={busyId === changingSub.id}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--primary"
                disabled={busyId === changingSub.id}
                onClick={handleChangePlanSubmit}
              >
                {busyId === changingSub.id ? "Updating…" : "Apply Plan Change"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
