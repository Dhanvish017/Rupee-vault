import { useState } from "react";
import { LoadError, type AdminPage } from "../AdminDashboard";
import type { SuperAdminDashboardStats } from "../../../lib/superadmin";

type TrendPoint = SuperAdminDashboardStats["charts"]["onboardingTrends"][number];

function OnboardingLineChart({ data }: { data: TrendPoint[] }) {
  const [seriesMode, setSeriesMode] = useState<"monthly" | "cumulative">("monthly");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (data.length === 0) {
    return <p style={{ color: "var(--ink-soft)" }}>No historical onboarding records yet.</p>;
  }

  const width = 560;
  const height = 220;
  const padLeft = 36;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = data.map((d) =>
    seriesMode === "cumulative" ? (d.cumulativeCount ?? d.count) : d.count
  );
  const rawMax = Math.max(...values, 1);
  const yMax = Math.max(rawMax, 2);

  const points = data.map((d, idx) => {
    const val = values[idx];
    const x = data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
    const y = padTop + plotH - (val / yMax) * plotH;
    return { ...d, value: val, x, y, idx };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : "";

  const activeIdx = hoveredIndex !== null && points[hoveredIndex] ? hoveredIndex : points.length - 1;
  const activePoint = points[activeIdx];

  const yTicks = Array.from(new Set([0, Math.round(yMax / 2), yMax])).sort((a, b) => a - b);

  return (
    <div style={{ marginTop: "0.75rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ display: "inline-flex", background: "#f1f5f9", padding: 3, borderRadius: 999 }}>
          <button
            type="button"
            onClick={() => setSeriesMode("monthly")}
            style={{
              border: 0,
              borderRadius: 999,
              padding: "4px 12px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: seriesMode === "monthly" ? "#4f46e5" : "transparent",
              color: seriesMode === "monthly" ? "#fff" : "#475569",
            }}
          >
            New / Month
          </button>
          <button
            type="button"
            onClick={() => setSeriesMode("cumulative")}
            style={{
              border: 0,
              borderRadius: 999,
              padding: "4px 12px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              background: seriesMode === "cumulative" ? "#4f46e5" : "transparent",
              color: seriesMode === "cumulative" ? "#fff" : "#475569",
            }}
          >
            Total Orgs
          </button>
        </div>

        {activePoint && (
          <div
            style={{
              fontSize: 12,
              background: "#eef2ff",
              color: "#312e81",
              padding: "4px 10px",
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            {activePoint.fullLabel || activePoint.month}:{" "}
            <strong>
              {activePoint.value} {seriesMode === "cumulative" ? "total" : activePoint.value === 1 ? "org" : "orgs"}
            </strong>
          </div>
        )}
      </div>

      <div style={{ position: "relative", width: "100%" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}
          role="img"
          aria-label="Organization onboarding line graph"
        >
          <defs>
            <linearGradient id="onboardAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#5b6cf0" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#5b6cf0" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => {
            const ty = padTop + plotH - (tick / yMax) * plotH;
            return (
              <g key={tick}>
                <line x1={padLeft} y1={ty} x2={width - padRight} y2={ty} stroke="#e2e8f0" strokeDasharray="3 4" />
                <text x={padLeft - 8} y={ty + 4} textAnchor="end" fontSize="11" fill="#64748b">
                  {tick}
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="url(#onboardAreaGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#5b6cf0"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {activePoint && (
            <line
              x1={activePoint.x}
              y1={padTop}
              x2={activePoint.x}
              y2={padTop + plotH}
              stroke="#c7d2fe"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          )}

          {points.map((p) => {
            const isActive = p.idx === activeIdx;
            return (
              <g
                key={p.monthKey || p.month}
                style={{ cursor: "pointer" }}
                tabIndex={0}
                onMouseEnter={() => setHoveredIndex(p.idx)}
                onFocus={() => setHoveredIndex(p.idx)}
                onClick={() => setHoveredIndex(p.idx)}
              >
                <circle cx={p.x} cy={p.y} r={18} fill="transparent" />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isActive ? 7 : 5}
                  fill={isActive ? "#4338ca" : "#ffffff"}
                  stroke="#4f46e5"
                  strokeWidth={isActive ? 3 : 2.5}
                />
                {isActive && (
                  <g transform={`translate(${Math.min(Math.max(p.x, 56), width - 56)}, ${Math.max(p.y - 16, 16)})`}>
                    <rect x="-46" y="-22" width="92" height="22" rx="6" fill="#1e1b4b" />
                    <text x="0" y="-7" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
                      {p.month}: {p.value}
                    </text>
                  </g>
                )}
                <text
                  x={p.x}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight={isActive ? "700" : "500"}
                  fill={isActive ? "#1e1b4b" : "#64748b"}
                >
                  {p.month}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface AdminOverviewProps {
  onNavigate: (page: AdminPage) => void;
  stats: SuperAdminDashboardStats | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export default function AdminOverview({
  onNavigate,
  stats,
  loading,
  error,
  onRetry,
}: AdminOverviewProps) {
  if (loading) {
    return (
      <div className="admin-loading" style={{ padding: "4rem 2rem", textAlign: "center" }}>
        <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>⚡</div>
        <h3 style={{ color: "var(--ink, #1e1b4b)", fontSize: "1.2rem", fontWeight: 700, margin: "0 0 8px" }}>
          Loading Live Platform Analytics…
        </h3>
        <p style={{ color: "var(--ink-soft, #5b5a7a)", fontSize: "0.9rem", margin: 0 }}>
          Connecting to Rupee Vault Super Admin Core database…
        </p>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="admin-overview">
        <LoadError
          label="Live platform analytics unavailable"
          message={error ?? "Platform statistics could not be loaded."}
          onRetry={onRetry}
        />
      </div>
    );
  }

  const m = stats.metrics;
  const charts = stats.charts;
  const onboardingTrends = charts.onboardingTrends || [];
  const planDistribution = charts.planDistribution || [];

  const statCards = [
    { label: "Total Organizations", value: String(m.totalOrganizations ?? 0), icon: "🏢", color: "#5b6cf0", bgColor: "#e8eaff", page: "organizations" as AdminPage },
    { label: "Active Organizations", value: String(m.activeOrganizations ?? 0), icon: "✅", color: "#10b981", bgColor: "#d1fae5", page: "organizations" as AdminPage },
    { label: "Suspended Organizations", value: String(m.suspendedOrganizations ?? 0), icon: "⚠️", color: "#ef4444", bgColor: "#fee2e2", page: "organizations" as AdminPage },
    { label: "Registered Users", value: String(m.totalRegisteredUsers), icon: "👥", color: "#0284c7", bgColor: "#e0f2fe", page: "admins" as AdminPage },
    { label: "Platform Activity", value: `${m.platformActivityScore}%`, icon: "⚡", color: "#6366f1", bgColor: "#e0e7ff", page: "reports" as AdminPage },
  ];

  return (
    <div className="admin-overview">
      {/* A failed refresh is shown verbatim rather than masked by stale/fake metrics. */}
      {error && (
        <LoadError
          label="Live analytics refresh failed"
          message={error}
          onRetry={onRetry}
        />
      )}

      {/* Overview Header */}
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Super Admin Dashboard</h1>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => onNavigate("onboarding")}
          >
            ➕ Onboard Company
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={onRetry}
            title="Refresh live metrics"
          >
            🔄 Refresh
          </button>
        </div>
      </div>

      {/* 10 Dashboard Overview Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
          gap: "1.2rem",
          marginBottom: "2rem",
        }}
      >
        {statCards.map((card) => (
          <div
            key={card.label}
            className="admin-stat-card"
            style={{ cursor: "pointer" }}
            onClick={() => onNavigate(card.page)}
          >
            <div className="admin-stat-card__icon" style={{ backgroundColor: card.bgColor, color: card.color }}>
              <span>{card.icon}</span>
            </div>
            <div className="admin-stat-card__info">
              <p className="admin-stat-card__label">{card.label}</p>
              <h3 className="admin-stat-card__value">{card.value}</h3>
            </div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: "1.5rem", marginBottom: "2rem" }}>
        {/* Onboarding & Activity Trends Line Graph */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>Organization Onboarding Trends</h3>
            <span style={{ fontSize: "0.85rem", color: "var(--ink-soft)" }}>Live Database Series</span>
          </div>
          <OnboardingLineChart data={onboardingTrends} />
        </div>

        {/* Subscription Plan Distribution */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>Plan Distribution</h3>
            <span style={{ fontSize: "0.85rem", color: "var(--ink-soft)" }}>Active Tiers</span>
          </div>
          <div style={{ marginTop: "1rem" }}>
            {planDistribution.map((p) => {
              const totalPlans = planDistribution.reduce((acc, curr) => acc + curr.count, 0) || 1;
              const pct = Math.round((p.count / totalPlans) * 100);
              const planTitle = p.plan || (p as any).name || "Standard";
              return (
                <div key={planTitle} style={{ marginBottom: "1rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: 4 }}>
                    <strong style={{ color: "var(--ink)" }}>{planTitle}</strong>
                    <span style={{ color: "var(--ink-soft)" }}>{p.count} orgs ({pct}%)</span>
                  </div>
                  <div style={{ width: "100%", height: 8, background: "#f0f2fe", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: "linear-gradient(90deg, #5e3a8c, #7468e0)", borderRadius: 4 }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
