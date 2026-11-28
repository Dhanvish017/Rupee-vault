import { useState, useEffect, useCallback } from "react";
import OrgAdminSidebar, { type OrgAdminPage } from "./org/OrgAdminSidebar";
import OrgDashboard from "./org/pages/OrgDashboard";
import OrgEmployees from "./org/pages/OrgEmployees";
import OrgFinanceTeam from "./org/pages/OrgFinanceTeam";
import OrgWallets from "./org/pages/OrgWallets";
import OrgCorporateBudget from "./org/pages/OrgCorporateBudget";
import OrgServices from "./org/pages/OrgServices";
import OrgReports from "./org/pages/OrgReports";
import OrgSubscription from "./org/pages/OrgSubscription";
import OrgSettings from "./org/pages/OrgSettings";
import OrgSupport from "./org/pages/OrgSupport";
import OrgContactUs from "./org/pages/OrgContactUs";

import {
  BellIcon,
  GearIcon,
  SearchIcon,
  HamburgerMenuIcon,
  ChevronDownIcon,
} from "../../components/Icons";
import {
  fetchOrgDashboard,
  fetchOrgProfile,
  fetchOrgNotifications,
  markAllNotificationsRead,
  type OrgDashboardSummary,
  type OrgNotification,
} from "../../lib/orgadmin";

interface OrgAdminDashboardProps {
  onSignOut: () => void;
  onNavigateTo?: (screenId: string) => void;
  userName?: string;
}

export default function OrgAdminDashboard({
  onSignOut,
  onNavigateTo,
  userName = "Admin",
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

  // Notification state
  const [notifications, setNotifications] = useState<OrgNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [notificationsUnavailable, setNotificationsUnavailable] = useState(false);
  const [notifActionError, setNotifActionError] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    // Promise.allSettled never rejects, so inspect every result explicitly.
    const [dashRes, profRes, notifRes] = await Promise.allSettled([
      fetchOrgDashboard(),
      fetchOrgProfile(),
      fetchOrgNotifications(),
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

    if (notifRes.status === "fulfilled" && Array.isArray(notifRes.value?.notifications)) {
      setNotifications(notifRes.value.notifications);
      setUnreadCount(notifRes.value.unreadCount ?? 0);
      setNotificationsUnavailable(false);
    } else {
      setNotifications([]);
      setUnreadCount(0);
      setNotificationsUnavailable(true);
      failures.push("notifications");
    }

    setLoadFailures(failures);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleMarkAllNotificationsRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifActionError(false);
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      setNotifActionError(true);
    }
  };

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

              {/* Notification Bell with Dynamic Unread Badge */}
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Audit & Notifications"
                  onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                  style={{ position: "relative" }}
                >
                  <BellIcon size={20} />
                  {unreadCount > 0 && (
                    <span
                      style={{
                        position: "absolute",
                        top: "-2px",
                        right: "-2px",
                        backgroundColor: "#ef4444",
                        color: "#fff",
                        borderRadius: "10px",
                        padding: "1px 5px",
                        fontSize: "0.68rem",
                        fontWeight: "bold",
                        lineHeight: 1.2,
                      }}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {/* Notification Dropdown */}
                {showNotifDropdown && (
                  <div
                    style={{
                      position: "absolute",
                      right: 0,
                      top: "100%",
                      marginTop: "8px",
                      width: "320px",
                      backgroundColor: "#fff",
                      borderRadius: "8px",
                      boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
                      border: "1px solid #e2e8f0",
                      zIndex: 1000,
                      color: "#1e293b",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        padding: "0.75rem 1rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        borderBottom: "1px solid #f1f5f9",
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllNotificationsRead}
                          style={{
                            background: "none",
                            border: "none",
                            color: "var(--admin-primary, #51449d)",
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    {notifActionError && (
                      <div
                        role="alert"
                        style={{
                          padding: "0.6rem 1rem",
                          color: "#991b1b",
                          background: "#fef2f2",
                          fontSize: "0.8rem",
                        }}
                      >
                        Could not mark notifications as read.{" "}
                        <button
                          type="button"
                          onClick={handleMarkAllNotificationsRead}
                          style={{ background: "none", border: "none", color: "inherit", textDecoration: "underline", cursor: "pointer" }}
                        >
                          Retry
                        </button>
                      </div>
                    )}
                    <div style={{ maxHeight: "280px", overflowY: "auto" }}>
                      {notificationsUnavailable ? (
                        <div style={{ padding: "1.5rem", textAlign: "center", color: "#991b1b", fontSize: "0.85rem" }}>
                          Notifications unavailable. Use Retry in the banner below.
                        </div>
                      ) : notifications.length === 0 ? (
                        <div style={{ padding: "1.5rem", textAlign: "center", color: "#64748b", fontSize: "0.85rem" }}>
                          No notifications yet.
                        </div>
                      ) : (
                        notifications.slice(0, 6).map((n) => (
                          <div
                            key={n.id}
                            style={{
                              padding: "0.75rem 1rem",
                              borderBottom: "1px solid #f8fafc",
                              backgroundColor: n.is_read ? "#fff" : "#f5f3ff",
                              fontSize: "0.82rem",
                            }}
                          >
                            <div style={{ fontWeight: 600, marginBottom: "0.2rem" }}>{n.title}</div>
                            <div style={{ color: "#64748b", lineHeight: 1.35 }}>{n.message}</div>
                            <div style={{ fontSize: "0.7rem", color: "#94a3b8", marginTop: "0.3rem" }}>
                              {new Date(n.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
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

              {/* Admin Avatar & Sign out */}
              <div className="avatar" aria-label="Organization Admin Profile">
                {userInitials}
              </div>
              <button type="button" className="hero__logout" onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </div>

          {/* Active Corporate Entity Pill */}
          <div
            className="company"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "default" }}
          >
            <span>{orgName}</span> <ChevronDownIcon size={16} />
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
          {page === "vendors" && (
            <div className="admin-page-card">
              <h2>Vendors &amp; escrow</h2>
              <p>Vendor records, invoices and escrow settlements are managed in the existing vendor portal.</p>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => onNavigateTo?.("vendor-portal")}
              >
                Open vendor portal
              </button>
            </div>
          )}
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
