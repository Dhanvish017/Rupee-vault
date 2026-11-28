import { useState, useEffect, useCallback, type FormEvent } from "react";
import {
  fetchSubscriptionPlans,
  saveSubscriptionPlan,
  type SubscriptionPlanRecord,
} from "../../../lib/superadmin";
import { LoadError, errorMessage } from "../AdminDashboard";

export default function AdminSubscriptionPlans() {
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<Partial<SubscriptionPlanRecord> | null>(null);
  const [saving, setSaving] = useState(false);
  const [featuresInput, setFeaturesInput] = useState("");

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSubscriptionPlans();
      setPlans(res.plans);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openEditor = (plan?: SubscriptionPlanRecord) => {
    setSaveError(null);
    if (plan) {
      setEditingPlan({ ...plan });
      setFeaturesInput(plan.features?.join("\n") || "");
    } else {
      setEditingPlan({
        name: "",
        code: "",
        description: "",
        monthly_price_paise: 0,
        annual_price_paise: 0,
        duration_months: 1,
        max_users: 10,
        max_transaction_limit_paise: 100000000,
        grace_period_days: 7,
        status: "active",
      });
      setFeaturesInput("Dual Maker-Checker Controls\nAutomated Reconciliation\nCorporate Spends");
    }
  };

  const savePlan = async () => {
    if (!editingPlan) return;
    setSaving(true);
    setSaveError(null);
    try {
      const features = featuresInput
        .split("\n")
        .map((f) => f.trim())
        .filter(Boolean);

      await saveSubscriptionPlan({
        ...editingPlan,
        features,
      });
      await loadPlans();
      setEditingPlan(null);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    void savePlan();
  };

  return (
    <div className="admin-subscription-plans">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Subscription Plans Management</h1>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => openEditor()}
        >
          ➕ Create New Plan
        </button>
      </div>

      {error && (
        <LoadError
          label="Unable to load subscription plans"
          message={error}
          onRetry={() => void loadPlans()}
        />
      )}

      {loading ? (
        <div className="admin-card" style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>
          Loading plans…
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "1.5rem" }}>
          {plans.map((plan) => (
            <div key={plan.id} className="admin-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: "1.25rem", color: "#1e293b" }}>{plan.name}</h3>
                    <code style={{ fontSize: "0.8rem", color: "#5b6cf0" }}>{plan.code}</code>
                  </div>
                  <span
                    style={{
                      background: plan.status === "active" ? "#d1fae5" : "#f1f5f9",
                      color: plan.status === "active" ? "#065f46" : "#64748b",
                      padding: "2px 8px",
                      borderRadius: 12,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      textTransform: "capitalize",
                    }}
                  >
                    {plan.status}
                  </span>
                </div>

                <p style={{ color: "#64748b", fontSize: "0.85rem", minHeight: 40 }}>{plan.description}</p>

                <div style={{ margin: "1rem 0", padding: "0.75rem", background: "#f8fafc", borderRadius: 8 }}>
                  <div style={{ fontSize: "1.5rem", fontWeight: "bold", color: "#1e293b" }}>
                    {plan.monthly_price_paise === 0 ? "Free" : `₹${(plan.monthly_price_paise / 100).toLocaleString("en-IN")}`}
                    <span style={{ fontSize: "0.85rem", fontWeight: "normal", color: "#64748b" }}> / month</span>
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#64748b", marginTop: 4 }}>
                    Annual: ₹{((plan.annual_price_paise || 0) / 100).toLocaleString("en-IN")} / yr
                  </div>
                </div>

                <div style={{ fontSize: "0.85rem", color: "#475569", marginBottom: "1rem" }}>
                  <div>👥 <strong>Max Users:</strong> {plan.max_users}</div>
                  <div>💳 <strong>Max Limit:</strong> ₹{((plan.max_transaction_limit_paise || 0) / 100).toLocaleString("en-IN")}</div>
                  <div>⏳ <strong>Grace Period:</strong> {plan.grace_period_days} days</div>
                </div>

                <div>
                  <strong style={{ fontSize: "0.8rem", color: "#475569", textTransform: "uppercase" }}>Features Included:</strong>
                  <ul style={{ listStyle: "disc", paddingLeft: "1.2rem", margin: "0.5rem 0", fontSize: "0.85rem", color: "#475569" }}>
                    {(plan.features || []).map((feat, i) => (
                      <li key={i}>{feat}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div style={{ marginTop: "1.5rem", paddingTop: "1rem", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={() => openEditor(plan)}
                >
                  Edit Plan
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Plan Editor Modal */}
      {editingPlan && (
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
          <div className="admin-card" style={{ maxWidth: 600, width: "90%", maxHeight: "90vh", overflowY: "auto", padding: "2rem" }}>
            <h3 style={{ marginBottom: "1rem" }}>{editingPlan.id ? "Edit Subscription Plan" : "Create Subscription Plan"}</h3>

            {saveError && (
              <LoadError
                label="Unable to save plan"
                message={saveError}
                onRetry={() => void savePlan()}
                retryLabel="Try Again"
              />
            )}

            <form onSubmit={handleSave}>
              <div className="admin-form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem" }}>
                <div className="admin-field">
                  <label>Plan Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingPlan.name || ""}
                    onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>Plan Code *</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={editingPlan.code || ""}
                    onChange={(e) => setEditingPlan({ ...editingPlan, code: e.target.value.toLowerCase().replace(/\s+/g, "_") })}
                    required
                  />
                </div>
              </div>

              <div className="admin-field" style={{ marginTop: "1rem" }}>
                <label>Description</label>
                <textarea
                  className="admin-input"
                  rows={2}
                  value={editingPlan.description || ""}
                  onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                />
              </div>

              <div className="admin-form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1rem", marginTop: "1rem" }}>
                <div className="admin-field">
                  <label>Monthly Price (₹)</label>
                  <input
                    type="number"
                    className="admin-input"
                    min={0}
                    value={(editingPlan.monthly_price_paise || 0) / 100}
                    onChange={(e) => setEditingPlan({ ...editingPlan, monthly_price_paise: Number(e.target.value) * 100 })}
                  />
                </div>
                <div className="admin-field">
                  <label>Annual Price (₹)</label>
                  <input
                    type="number"
                    className="admin-input"
                    min={0}
                    value={(editingPlan.annual_price_paise || 0) / 100}
                    onChange={(e) => setEditingPlan({ ...editingPlan, annual_price_paise: Number(e.target.value) * 100 })}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem", marginTop: "1rem" }}>
                <div className="admin-field">
                  <label>Max Users</label>
                  <input
                    type="number"
                    className="admin-input"
                    min={1}
                    value={editingPlan.max_users || 5}
                    onChange={(e) => setEditingPlan({ ...editingPlan, max_users: Number(e.target.value) })}
                  />
                </div>
                <div className="admin-field">
                  <label>Max Limit (₹)</label>
                  <input
                    type="number"
                    className="admin-input"
                    min={1000}
                    value={(editingPlan.max_transaction_limit_paise || 0) / 100}
                    onChange={(e) => setEditingPlan({ ...editingPlan, max_transaction_limit_paise: Number(e.target.value) * 100 })}
                  />
                </div>
                <div className="admin-field">
                  <label>Grace Period (Days)</label>
                  <input
                    type="number"
                    className="admin-input"
                    min={0}
                    value={editingPlan.grace_period_days || 7}
                    onChange={(e) => setEditingPlan({ ...editingPlan, grace_period_days: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="admin-field" style={{ marginTop: "1rem" }}>
                <label>Plan Features (One per line)</label>
                <textarea
                  className="admin-input"
                  rows={4}
                  value={featuresInput}
                  onChange={(e) => setFeaturesInput(e.target.value)}
                />
              </div>

              <div className="admin-field" style={{ marginTop: "1rem" }}>
                <label>Status</label>
                <select
                  className="admin-input"
                  value={editingPlan.status || "active"}
                  onChange={(e) => setEditingPlan({ ...editingPlan, status: e.target.value as "active" | "inactive" })}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "2rem" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={() => setEditingPlan(null)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={saving}
                >
                  {saving ? "Saving Plan…" : "Save Plan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
