import { useState } from "react";
import { type OrgDashboardSummary, formatINR } from "../../../../lib/orgadmin";

interface OrgDashboardProps {
  summary: OrgDashboardSummary | null;
  recentActivities: any[];
  monthlyData: { month: string; funds: number; expenses: number }[];
  onNavigate: (page: any, opts?: any) => void;
  searchQuery?: string;
  dashboardUnavailable?: boolean;
}

// Documented semantics: /api/organization/dashboard returns month-level
// buckets for the latest six months only. The period control therefore
// selects whole buckets: "month" = latest bucket, "last_month" = the
// preceding bucket, "last6" = every returned bucket. Sub-month ranges
// (today / 7 days / 30 days) and custom ranges are not supported by the
// API and are deliberately not offered as controls.
type DateFilter = "month" | "last_month" | "last6";

const money = (value: number | null | undefined) =>
  value == null ? "Unavailable" : formatINR(value);
const count = (value: number | null | undefined) =>
  value == null ? "Unavailable" : String(value);

function UnavailablePanel({ label }: { label: string }) {
  return (
    <div
      role="alert"
      style={{
        padding: "28px 16px",
        textAlign: "center",
        color: "#991b1b",
        background: "#fef2f2",
        borderRadius: 8,
        fontSize: 13,
      }}
    >
      {label} unavailable — use Retry in the banner above.
    </div>
  );
}

export default function OrgDashboard({
  summary,
  recentActivities,
  monthlyData,
  onNavigate,
  searchQuery,
  dashboardUnavailable = false,
}: OrgDashboardProps) {
  const [dateFilter, setDateFilter] = useState<DateFilter>("last6");

  const totalFunds = summary?.totalFundsPaise;
  const availableFunds = summary?.availablePaise;
  const allocatedFunds = summary?.allocatedPaise;
  const reservedFunds = summary?.reservedPaise;
  const totalExpenses = summary?.totalExpensesPaise;

  const query = (searchQuery ?? "").trim().toLowerCase();
  const matchesQuery = (value: unknown) =>
    !query || String(value ?? "").toLowerCase().includes(query);

  const visibleActivities = recentActivities.filter(
    (a) => matchesQuery(a.action) || matchesQuery(a.entity_type) || matchesQuery(a.entity_id)
  );

  const periodData =
    dateFilter === "month"
      ? monthlyData.slice(-1)
      : dateFilter === "last_month"
        ? monthlyData.slice(-2, -1)
        : monthlyData;
  const visibleMonthly = periodData.filter((m) => matchesQuery(m.month));
  const periodLabel =
    dateFilter === "month" ? "Current month" : dateFilter === "last_month" ? "Previous month" : "Last 6 months";

  return (
    <div className="org-dashboard">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Welcome back, Organization Admin!</h1>
          {query && (
            <p style={{ margin: "6px 0 0", fontSize: 12, color: "#64748b" }}>
              Showing dashboard results for “{searchQuery?.trim()}”. Clear the search box to see all.
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => onNavigate("corporate_budget", { openBudgetWizard: true })}
          >
            ⚖️ Create Budget Policy
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={() => onNavigate("employees")}
          >
            ➕ Add Employee
          </button>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div className="admin-kpi-grid" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Total Employees</span>
            <span style={{ fontSize: 22 }}>👥</span>
          </div>
          <div className="admin-kpi-card__value">{count(summary?.totalEmployees)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#6366f1", cursor: "pointer" }} onClick={() => onNavigate("employees")}>
            Manage roster →
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Company Total Funds</span>
            <span style={{ fontSize: 22 }}>🏦</span>
          </div>
          <div className="admin-kpi-card__value">{money(totalFunds)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#10b981" }}>
            Available: {money(availableFunds)}
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Total Expenses</span>
            <span style={{ fontSize: 22 }}>📊</span>
          </div>
          <div className="admin-kpi-card__value">{money(totalExpenses)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#64748b" }}>
            Allocated: {money(allocatedFunds)}
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Enabled Services</span>
            <span style={{ fontSize: 22 }}>⚡</span>
          </div>
          <div className="admin-kpi-card__value">{count(summary?.enabledServices)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#4f46e5", cursor: "pointer" }} onClick={() => onNavigate("services")}>
            Configure services →
          </div>
        </div>
      </div>

      {/* Date Filters Row — filters the month buckets returned by the API */}
      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "12px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink, #1e1b4b)" }}>
            PERIOD FILTER:
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {[
              { id: "month", label: "This Month" },
              { id: "last_month", label: "Last Month" },
              { id: "last6", label: "Last 6 Months" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`admin-filter-pill ${dateFilter === f.id ? "admin-filter-pill--active" : ""}`}
                onClick={() => setDateFilter(f.id as DateFilter)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <p style={{ margin: "10px 0 0", fontSize: 11, color: "#64748b" }}>
          The API supplies month-level totals only, so each option selects whole month buckets from the latest six months.
        </p>
      </div>

      {/* Financial Overview & Wallet Overview Row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem", marginBottom: "1.5rem" }}>
        {/* Financial Activity */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>📈 Financial Overview</h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>{periodLabel} Activity</span>
          </div>
          {dashboardUnavailable ? (
            <UnavailablePanel label="Financial overview" />
          ) : visibleMonthly.length === 0 ? (
            <div style={{ padding: "28px 16px", textAlign: "center", color: "#64748b", fontSize: 13 }}>
              {query ? `No financial data matches “${searchQuery?.trim()}”.` : "No financial data recorded for this period."}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {visibleMonthly.map((m) => {
                const maxVal = Math.max(0, ...periodData.map((d) => Number(d.funds) || 0));
                const pctFunds = maxVal > 0 ? Math.min(100, Math.round((m.funds / maxVal) * 100)) : 0;
                const pctExp = maxVal > 0 ? Math.min(100, Math.round((m.expenses / maxVal) * 100)) : 0;
                return (
                  <div key={m.month}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                      <span style={{ fontWeight: 600, color: "#1e293b" }}>{m.month}</span>
                      <span style={{ color: "#64748b" }}>
                        Funds: <strong>{money(m.funds)}</strong> | Expenses: <strong>{money(m.expenses)}</strong>
                      </span>
                    </div>
                    <div style={{ height: 8, background: "#f1f5f9", borderRadius: 4, overflow: "hidden", display: "flex", gap: 2 }}>
                      <div style={{ width: `${pctFunds}%`, background: "linear-gradient(90deg, #4f46e5, #6366f1)", height: "100%" }} />
                      <div style={{ width: `${pctExp}%`, background: "#ef4444", height: "100%" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Wallet Overview */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>💳 Wallet Overview</h3>
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              style={{ padding: "4px 10px", fontSize: "0.8rem" }}
              onClick={() => onNavigate("wallets")}
            >
              View Ledger
            </button>
          </div>
          {dashboardUnavailable ? (
            <UnavailablePanel label="Wallet overview" />
          ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ background: "#f8fafc", padding: 14, borderRadius: 12, border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>AVAILABLE FOR ALLOCATION</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: "#10b981", marginTop: 2 }}>
                {money(availableFunds)}
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
                Unrestricted treasury liquid reserves
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div style={{ background: "#f8fafc", padding: 12, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>ALLOCATED FUNDS</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#4f46e5", marginTop: 2 }}>
                  {money(allocatedFunds)}
                </div>
              </div>
              <div style={{ background: "#f8fafc", padding: 12, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>RESERVED FUNDS</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#f59e0b", marginTop: 2 }}>
                  {money(reservedFunds)}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12, color: "#64748b", lineHeight: 1.5 }}>
              🔒 <strong>Corporate Governance:</strong> Funds can only be allocated through Finance-authorized Corporate Budget policies. No direct manual modifications permitted.
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem" }}>
        {/* Recent Activities */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>📋 Recent Corporate Activities</h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>Immutable Audit Trail</span>
          </div>
          {dashboardUnavailable ? (
            <UnavailablePanel label="Recent activities" />
          ) : visibleActivities.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {visibleActivities.slice(0, 6).map((a, i) => (
                <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0", borderBottom: "1px solid #f8fafc" }}>
                  <span style={{ fontSize: 16, marginTop: 2 }}>🔹</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "#1e293b" }}>{a.action}</div>
                    <div style={{ fontSize: 11, color: "#64748b" }}>
                      Entity: {a.entity_type} {a.entity_id ? `(#${a.entity_id.slice(0, 8)})` : ""} · {new Date(a.created_at).toLocaleString("en-IN")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: "#64748b", margin: 0, fontSize: 13 }}>
              {query ? `No activities match “${searchQuery?.trim()}”.` : "No recent activities recorded yet."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

