import { useState, useEffect } from "react";
import { employeeApi, type SpendingAnalysis } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";

export default function EmployeeSpending() {
  const [data, setData] = useState<SpendingAnalysis | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSpending();
  }, []);

  const loadSpending = async () => {
    setLoading(true);
    try {
      const res = await employeeApi.getSpendingAnalysis();
      setData(res);
    } catch (err) {
      console.error("Failed to load spending analysis", err);
    } finally {
      setLoading(false);
    }
  };

  const totalSpent = data?.totalSpentPaise || 0;
  const categories = data?.categoryBreakdown || [];
  const policies = data?.policyBreakdown || [];
  const topMerchants = data?.topMerchants || [];
  const monthlyTrends = data?.monthlyTrends || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div className="admin-card" style={{ padding: "20px 24px" }}>
        <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
          Spending Analytics
        </h1>
      </div>

      {loading ? (
        <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
          Loading spending analytics...
        </div>
      ) : (
        <>
          {/* Top Metric Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
            <div className="admin-card" style={{ padding: "18px 20px" }}>
              <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
                Total Expenditure
              </div>
              <div style={{ fontSize: "24px", fontWeight: 700, color: "#1e1b4b", marginTop: "4px" }}>
                {formatINR(totalSpent)}
              </div>
              <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                Settled via corporate allowances
              </div>
            </div>

            <div className="admin-card" style={{ padding: "18px 20px" }}>
              <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
                Active Categories
              </div>
              <div style={{ fontSize: "24px", fontWeight: 700, color: "#4f46e5", marginTop: "4px" }}>
                {categories.length}
              </div>
              <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                Merchant industry segments
              </div>
            </div>

            <div className="admin-card" style={{ padding: "18px 20px" }}>
              <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
                Policies Utilized
              </div>
              <div style={{ fontSize: "24px", fontWeight: 700, color: "#059669", marginTop: "4px" }}>
                {policies.length}
              </div>
              <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                Corporate budget streams
              </div>
            </div>
          </div>

          {/* Grid: Category Breakdown & Policy Breakdown */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "20px" }}>
            {/* Category Breakdown */}
            <div className="admin-card" style={{ padding: "22px" }}>
              <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                Spending by Merchant Category
              </h2>

              {categories.length === 0 ? (
                <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
                  No expenditures recorded yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {categories.map((cat, idx) => {
                    const pct = totalSpent > 0 ? Math.round((cat.total_paise / totalSpent) * 100) : 0;
                    return (
                      <div key={idx}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", marginBottom: "4px" }}>
                          <span style={{ fontWeight: 600, color: "#1e1b4b" }}>{cat.category}</span>
                          <span style={{ fontWeight: 700, color: "#475569" }}>
                            {formatINR(cat.total_paise)} ({pct}%)
                          </span>
                        </div>
                        <div style={{ height: "8px", width: "100%", background: "#f1f5f9", borderRadius: "4px", overflow: "hidden" }}>
                          <div
                            style={{
                              height: "100%",
                              width: `${pct}%`,
                              background: idx % 3 === 0 ? "#6366f1" : idx % 3 === 1 ? "#06b6d4" : "#f59e0b",
                              borderRadius: "4px",
                            }}
                          />
                        </div>
                        <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                          {cat.tx_count} payment{cat.tx_count > 1 ? "s" : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Policy Breakdown */}
            <div className="admin-card" style={{ padding: "22px" }}>
              <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                Spending by Corporate Policy
              </h2>

              {policies.length === 0 ? (
                <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
                  No expenditures recorded yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {policies.map((p, idx) => {
                    const pct = totalSpent > 0 ? Math.round((p.total_paise / totalSpent) * 100) : 0;
                    return (
                      <div key={idx}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", marginBottom: "4px" }}>
                          <span style={{ fontWeight: 600, color: "#1e1b4b" }}>{p.policy_name}</span>
                          <span style={{ fontWeight: 700, color: "#475569" }}>
                            {formatINR(p.total_paise)} ({pct}%)
                          </span>
                        </div>
                        <div style={{ height: "8px", width: "100%", background: "#f1f5f9", borderRadius: "4px", overflow: "hidden" }}>
                          <div
                            style={{
                              height: "100%",
                              width: `${pct}%`,
                              background: idx % 2 === 0 ? "#10b981" : "#a855f7",
                              borderRadius: "4px",
                            }}
                          />
                        </div>
                        <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                          {p.tx_count} transaction{p.tx_count > 1 ? "s" : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Grid: Top Merchants & Monthly Trends */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "20px" }}>
            {/* Top Merchants Visited */}
            <div className="admin-card" style={{ padding: "22px" }}>
              <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                Top Merchants Visited
              </h2>

              {topMerchants.length === 0 ? (
                <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
                  No merchant visits yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {topMerchants.map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "10px 12px",
                        background: "#f8fafc",
                        borderRadius: "8px",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: "13.5px", fontWeight: 600, color: "#1e1b4b" }}>
                          {m.merchant_name}
                        </div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>
                          {m.category} &bull; {m.visit_count} visit{m.visit_count > 1 ? "s" : ""}
                        </div>
                      </div>
                      <div style={{ fontSize: "14px", fontWeight: 700, color: "#e11d48" }}>
                        {formatINR(m.total_paise)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Monthly Trends */}
            <div className="admin-card" style={{ padding: "22px" }}>
              <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                Monthly Expenditure Trends
              </h2>

              {monthlyTrends.length === 0 ? (
                <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
                  No monthly data yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {monthlyTrends.map((trend, idx) => (
                    <div key={idx} style={{ padding: "10px 12px", background: "#f8fafc", borderRadius: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 600 }}>
                        <span>{trend.month}</span>
                        <span style={{ color: "#4f46e5" }}>{formatINR(trend.total_paise)}</span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                        {trend.tx_count} payment{trend.tx_count > 1 ? "s" : ""} recorded
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
