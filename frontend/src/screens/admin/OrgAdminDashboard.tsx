import { useState, useEffect, useCallback } from "react";
import AvatarMenu from "../../components/AvatarMenu";
import OrgAdminSidebar, { type OrgAdminPage } from "./org/OrgAdminSidebar";
import OrgDashboard from "./org/pages/OrgDashboard";
import OrgEmployees from "./org/pages/OrgEmployees";
import OrgFinanceTeam from "./org/pages/OrgFinanceTeam";
import OrgWallets from "./org/pages/OrgWallets";
import OrgVendors from "./org/pages/OrgVendors";
import OrgCorporateBudget from "./org/pages/OrgCorporateBudget";
import OrgServices from "./org/pages/OrgServices";
import OrgReports from "./org/pages/OrgReports";
import OrgSubscription from "./org/pages/OrgSubscription";
import OrgSettings from "./org/pages/OrgSettings";
import OrgSupport from "./org/pages/OrgSupport";
import OrgContactUs from "./org/pages/OrgContactUs";

import {
  GearIcon,
  SearchIcon,
  HamburgerMenuIcon,
} from "../../components/Icons";
import {
  fetchOrgDashboard,
  fetchOrgProfile,
  type OrgDashboardSummary,
} from "../../lib/orgadmin";

interface OrgAdminDashboardProps {
  onSignOut: () => void;
  onNavigateTo?: (screenId: string) => void;
  userName?: string;
  userEmail?: string;
}

export default function OrgAdminDashboard({
  onSignOut,
  onNavigateTo,
  userName = "Admin",
  userEmail,
}: OrgAdminDashboardProps) {
  const [page, setPage] = useState<OrgAdminPage>("dashboard");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [autoOpenBudgetWizard, setAutoOpenBudgetWizard] = useState(false);

  const handleNavigate = (targetPage: OrgAdminPage, opts?: { openBudgetWizard?: boolean }) => {
    setPage(targetPage);
    if (opts?.openBudgetWizard) {
      setAutoOpenBudgetWizard(true);
    }
  };

  // Organization data
  const [orgProfile, setOrgProfile] = useState<any>(null);
  const [summary, setSummary] = useState<OrgDashboardSummary | null>(null);
  const [recentActivities, setRecentActivities] = useState<any[]>([]);
  const [monthlyData, setMonthlyData] = useState<{ month: string; funds: number; expenses: number }[]>([]);
  const [dashboardUnavailable, setDashboardUnavailable] = useState(false);
  const [loadFailures, setLoadFailures] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    // Promise.allSettled never rejects, so inspect every result explicitly.
    const [dashRes, profRes] = await Promise.allSettled([
      fetchOrgDashboard(),
      fetchOrgProfile(),
    ]);

    const failures: string[] = [];

    if (dashRes.status === "fulfilled" && dashRes.value?.summary) {
      setSummary(dashRes.value.summary);
      setRecentActivities(dashRes.value.recentActivities ?? []);
      setMonthlyData(dashRes.value.monthlyData ?? []);
      setDashboardUnavailable(false);
    } else {
      // Do not render partial/empty dashboard data as if it were real.
      setSummary(null);
      setRecentActivities([]);
      setMonthlyData([]);
      setDashboardUnavailable(true);
      failures.push("dashboard summary and activity");
    }

    if (profRes.status === "fulfilled" && profRes.value?.organization) {
      setOrgProfile(profRes.value.organization);
    } else {
      setOrgProfile(null);
      failures.push("organization profile");
    }

    setLoadFailures(failures);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Never invent an organization identity when the profile request failed.
  const orgName = orgProfile?.name || orgProfile?.company_name || "Organization name unavailable";
  const userInitials = (userName || "Org Admin")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning," : hour < 17 ? "Good Afternoon," : "Good Evening,";

  return (
    <div className="admin-shell">
      {/* Sidebar with 13 working items & responsive drawer */}
      <OrgAdminSidebar
        activePage={page}
        onNavigate={setPage}
        onLogout={onSignOut}
        orgName={orgName}
        mobileOpen={mobileNavOpen}
        onCloseMobileNav={() => setMobileNavOpen(false)}
      />

      <div className="admin-main">
        {/* Exact Hero Header matching Super Admin Purple Gradient & Wave */}
        <header className="hero hero--admin">
          <div className="hero__row">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button
                type="button"
                className="admin-hamburger-btn"
                aria-label="Open Organization Admin Navigation"
                onClick={() => setMobileNavOpen(true)}
              >
                <HamburgerMenuIcon size={24} />
              </button>
              <div>
                <p className="hero__greeting">{greeting}</p>
                <h1 className="hero__name">
                  {userName || "Organization Admin"} <span aria-hidden="true">👋</span>
                </h1>
              </div>
            </div>

            <div className="hero__right">
              {/* Search Pill */}
              <div className="admin-search-pill">
                <SearchIcon size={16} />
                <input
                  type="text"
                  placeholder="Search dashboard activity…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Quick Settings shortcut */}
              <button
                type="button"
                className="icon-btn"
                aria-label="Settings"
                onClick={() => setPage("settings")}
              >
                <GearIcon size={20} />
              </button>

              {/* Admin Avatar */}
              <AvatarMenu
                initials={userInitials}
                name={userName}
                email={userEmail}
                roleLabel="Organization Admin"
                onOpenProfile={() => setPage("settings")}
                profileLabel="Organization settings"
                onLogout={onSignOut}
                ariaLabel="Organization Admin Account Menu"
              />
            </div>
          </div>
        </header>

        {/* Content Area rendering all 13 pages */}
        <div className="admin-content">
          {loadFailures.length > 0 && (
            <div
              role="alert"
              style={{
                marginBottom: "1.25rem",
                padding: "12px 16px",
                borderRadius: 10,
                border: "1px solid #fecaca",
                background: "#fef2f2",
                color: "#991b1b",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                fontSize: 13,
              }}
            >
              <span>
                <strong>Could not load: {loadFailures.join(", ")}.</strong> Those sections are unavailable.
              </span>
              <button
                type="button"
                className="admin-btn admin-btn--secondary"
                onClick={() => void loadData()}
                disabled={loading}
              >
                {loading ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}

          {page === "dashboard" && (
            <OrgDashboard
              summary={summary}
              recentActivities={recentActivities}
              monthlyData={monthlyData}
              onNavigate={handleNavigate}
              searchQuery={searchQuery}
              dashboardUnavailable={dashboardUnavailable}
            />
          )}

          {page === "employees" && <OrgEmployees />}
          {page === "finance" && <OrgFinanceTeam />}
          {page === "wallets" && <OrgWallets />}
          {page === "vendors" && <OrgVendors />}
          {page === "corporate_budget" && (
            <OrgCorporateBudget
              autoOpenWizard={autoOpenBudgetWizard}
              onWizardClose={() => setAutoOpenBudgetWizard(false)}
            />
          )}
          {page === "services" && <OrgServices />}
          {page === "reports" && <OrgReports />}
          {page === "subscription" && <OrgSubscription />}
          {page === "settings" && <OrgSettings />}
          {page === "support" && <OrgSupport />}
          {page === "contact" && <OrgContactUs />}
        </div>
      </div>
    </div>
  );
}
