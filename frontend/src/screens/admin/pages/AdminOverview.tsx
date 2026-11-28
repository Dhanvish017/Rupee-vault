import { LoadError, type AdminPage } from "../AdminDashboard";
import type { SuperAdminDashboardStats } from "../../../lib/superadmin";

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

  const maxOnboard = Math.max(...onboardingTrends.map((d) => d.count), 1);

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
        {/* Onboarding & Activity Trends Chart */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>Organization Onboarding Trends</h3>
            <span style={{ fontSize: "0.85rem", color: "var(--ink-soft)" }}>Monthly Registrations</span>
          </div>
          {onboardingTrends.length > 0 ? (
            <div style={{ marginTop: "1rem" }}>
              <div style={{ display: "flex", alignItems: "flex-end", height: 180, gap: "1rem", paddingBottom: "1.5rem", borderBottom: "1px solid #edf0fe" }}>
                {onboardingTrends.map((t) => (
                  <div key={t.month} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
                    <div
                      style={{
                        width: "100%",
                        maxWidth: 36,
                        height: `${Math.max((t.count / maxOnboard) * 100, 10)}%`,
                        background: "linear-gradient(180deg, #5e3a8c 0%, #7468e0 100%)",
                        borderRadius: "6px 6px 0 0",
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "center",
                        color: "#fff",
                        fontSize: "0.75rem",
                        paddingTop: 2,
                      }}
                    >
                      {t.count}
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "var(--ink-soft)", marginTop: 6 }}>{t.month}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p style={{ color: "var(--ink-soft)" }}>No historical onboarding records yet.</p>
          )}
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
