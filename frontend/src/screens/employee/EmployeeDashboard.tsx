import { useState, useEffect, useCallback } from "react";
import EmployeeSidebar, { type EmployeePage } from "./EmployeeSidebar";
import EmployeeOverviewTab from "./pages/EmployeeOverview";
import EmployeePolicies from "./pages/EmployeePolicies";
import EmployeeWallet from "./pages/EmployeeWallet";
import EmployeeScanPay from "./pages/EmployeeScanPay";
import EmployeeTransactions from "./pages/EmployeeTransactions";
import EmployeeSpending from "./pages/EmployeeSpending";
import EmployeeNotifications from "./pages/EmployeeNotifications";
import EmployeeProfileScreen from "./pages/EmployeeProfile";
import EmployeeSupport from "./pages/EmployeeSupport";
import EmployeeContactUs from "./pages/EmployeeContactUs";

import {
  BellIcon,
  HamburgerMenuIcon,
  CloseIcon,
  WalletIcon,
  SearchIcon,
  GearIcon,
} from "../../components/Icons";
import {
  employeeApi,
  type EmployeeOverview,
  type EmployeeProfile,
  type EmployeeNotification,
} from "../../lib/employee";
import { formatINR } from "../../lib/orgadmin";

interface EmployeeDashboardProps {
  onSignOut: () => void;
  userName?: string;
}

export default function EmployeeDashboard({
  onSignOut,
  userName = "Employee",
}: EmployeeDashboardProps) {
  const [page, setPage] = useState<EmployeePage>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [navExtra, setNavExtra] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Data states
  const [overviewData, setOverviewData] = useState<EmployeeOverview | null>(null);
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailures, setLoadFailures] = useState<string[]>([]);
  const [notificationsUnavailable, setNotificationsUnavailable] = useState(false);

  // Notification dropdown
  const [notifications, setNotifications] = useState<EmployeeNotification[]>([]);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    // Promise.allSettled never rejects, so inspect every result explicitly.
    const [overviewRes, profileRes, notifRes] = await Promise.allSettled([
      employeeApi.getOverview(),
      employeeApi.getProfile(),
      employeeApi.getNotifications(),
    ]);

    const failures: string[] = [];

    if (overviewRes.status === "fulfilled" && overviewRes.value) {
      setOverviewData(overviewRes.value);
    } else {
      setOverviewData(null);
      failures.push("overview");
    }

    if (profileRes.status === "fulfilled" && profileRes.value?.profile) {
      setProfile(profileRes.value.profile);
    } else {
      setProfile(null);
      failures.push("profile");
    }

    if (notifRes.status === "fulfilled" && Array.isArray(notifRes.value?.notifications)) {
      setNotifications(notifRes.value.notifications);
      setNotificationsUnavailable(false);
    } else {
      setNotifications([]);
      setNotificationsUnavailable(true);
      failures.push("notifications");
    }

    setLoadFailures(failures);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const handleNavigate = (targetPage: EmployeePage, extra?: any) => {
    setPage(targetPage);
    setNavExtra(extra || null);
    setMobileNavOpen(false);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;
  const displayName = profile?.name || userName;
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "EM";

  const searchTerm = searchQuery.trim().toLowerCase();
  const visibleNotifications = notifications.filter(
    (n) =>
      !searchTerm ||
      n.title.toLowerCase().includes(searchTerm) ||
      n.message.toLowerCase().includes(searchTerm)
  );
  const availableBalance = overviewData?.metrics?.available_balance_paise;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning," : hour < 17 ? "Good Afternoon," : "Good Evening,";

  return (
    <div className="admin-shell">
      {/* Sidebar matching Super Admin / Org Admin */}
      <EmployeeSidebar
        activePage={page}
        onNavigate={handleNavigate}
        onLogout={onSignOut}
        employeeName={displayName}
        employeeId={profile?.employee_id ?? "ID unavailable"}
        mobileOpen={mobileNavOpen}
        onCloseMobileNav={() => setMobileNavOpen(false)}
      />

      {/* Main Content Area */}
      <div className="admin-main">
        {/* Exact Hero Header with Rupee Vault Purple Gradient & Detailing */}
        <header className="hero hero--admin">
          <div className="hero__row">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button
                type="button"
                className="admin-hamburger-btn"
                aria-label="Open Employee Navigation"
                onClick={() => setMobileNavOpen(true)}
              >
                <HamburgerMenuIcon size={24} />
              </button>
              <div>
                <p className="hero__greeting">{greeting}</p>
                <h1 className="hero__name">
                  {displayName} <span aria-hidden="true">👋</span>
                </h1>
              </div>
            </div>

            <div className="hero__right">
              {/* Search Pill */}
              <div className="admin-search-pill">
                <SearchIcon size={16} />
                <input
                  type="text"
                  placeholder="Search policies, notifications…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Notification Bell Dropdown */}
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Notifications"
                  onClick={() => setShowNotifDropdown(!showNotifDropdown)}
                  style={{ position: "relative" }}
                >
                  <BellIcon size={20} />
                  {unreadCount > 0 && (
                    <span
                      style={{
                        position: "absolute",
                        top: 2,
                        right: 2,
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        background: "#ef4444",
                        color: "#ffffff",
                        fontSize: "9px",
                        fontWeight: 700,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "2px solid #ffffff",
                      }}
                    >
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>

                {showNotifDropdown && (
                  <div
                    style={{
                      position: "absolute",
                      right: 0,
                      top: "42px",
                      width: "320px",
                      background: "#ffffff",
                      borderRadius: "12px",
                      boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.15)",
                      border: "1px solid #e2e8f0",
                      padding: "16px",
                      zIndex: 50,
                      color: "#1e293b",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                      <strong style={{ fontSize: "14px", color: "#1e1b4b" }}>
                        Notifications ({unreadCount} unread)
                      </strong>
                      <button
                        type="button"
                        onClick={() => setShowNotifDropdown(false)}
                        style={{ border: "none", background: "transparent", color: "#64748b", cursor: "pointer" }}
                      >
                        <CloseIcon size={16} />
                      </button>
                    </div>

                    <div style={{ maxHeight: "240px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
                      {notificationsUnavailable ? (
                        <div style={{ fontSize: "12px", color: "#991b1b", textAlign: "center", padding: "16px 0" }}>
                          Notifications unavailable. Use Retry in the banner below.
                        </div>
                      ) : visibleNotifications.length === 0 ? (
                        <div style={{ fontSize: "12px", color: "#64748b", textAlign: "center", padding: "16px 0" }}>
                          {searchTerm ? `No notifications match “${searchQuery.trim()}”.` : "No notifications."}
                        </div>
                      ) : (
                        visibleNotifications.slice(0, 5).map((n) => (
                          <div
                            key={n.id}
                            style={{
                              padding: "8px 10px",
                              borderRadius: "6px",
                              background: n.read ? "#f8fafc" : "#f0fdf4",
                              fontSize: "12px",
                              borderBottom: "1px solid #f1f5f9",
                            }}
                          >
                            <div style={{ fontWeight: 600, color: "#1e1b4b" }}>{n.title}</div>
                            <div style={{ color: "#475569", marginTop: "2px" }}>{n.message}</div>
                          </div>
                        ))
                      )}
                    </div>

                    <div style={{ marginTop: "12px", paddingTop: "8px", borderTop: "1px solid #f1f5f9", textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNotifDropdown(false);
                          handleNavigate("notifications");
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#6366f1",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        View All Notifications &rarr;
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Settings icon */}
              <button
                type="button"
                className="icon-btn"
                aria-label="Profile Settings"
                onClick={() => handleNavigate("profile")}
              >
                <GearIcon size={20} />
              </button>

              {/* Avatar circle */}
              <div
                className="avatar"
                aria-label="Employee Profile"
                onClick={() => handleNavigate("profile")}
                style={{ cursor: "pointer" }}
              >
                {initials}
              </div>

              {/* Sign out */}
              <button type="button" className="hero__logout" onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </div>

          {/* Active Balance Status Pill */}
          <div
            className="company"
            style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "default" }}
          >
            <WalletIcon size={16} />
            <span>
              Available Allowance:{" "}
              <strong>
                {availableBalance == null ? "Unavailable" : formatINR(availableBalance)}
              </strong>
            </span>
            <span style={{ opacity: 0.5 }}>&bull;</span>
            <span>
              {profile?.employee_id ?? "Employee ID unavailable"}
            </span>
          </div>
        </header>

        {/* Content Area Rendering All 10 Pages with Matching Admin Styling */}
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
                onClick={() => void loadAllData()}
                disabled={loading}
              >
                {loading ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}

          {page === "overview" && (
            <EmployeeOverviewTab
              data={overviewData}
              loading={loading}
              onNavigate={handleNavigate}
              onRefresh={loadAllData}
              searchQuery={searchQuery}
            />
          )}

          {page === "policies" && (
            <EmployeePolicies
              initialPolicyId={navExtra?.selectedPolicyId}
              onNavigateToScan={(polId) => handleNavigate("scan-pay", { policyId: polId })}
            />
          )}

          {page === "wallet" && <EmployeeWallet />}

          {page === "scan-pay" && (
            <EmployeeScanPay
              initialPolicyId={navExtra?.policyId}
              onPaymentSuccess={loadAllData}
            />
          )}

          {page === "transactions" && <EmployeeTransactions />}

          {page === "spending" && <EmployeeSpending />}

          {page === "notifications" && <EmployeeNotifications />}

          {page === "profile" && (
            <EmployeeProfileScreen
              initialProfile={profile}
              onProfileUpdated={(updated) => setProfile(updated)}
            />
          )}

          {page === "support" && <EmployeeSupport />}

          {page === "contact" && <EmployeeContactUs />}
        </div>
      </div>
    </div>
  );
}
