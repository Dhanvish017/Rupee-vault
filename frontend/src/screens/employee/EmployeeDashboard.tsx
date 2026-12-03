import { useState, useEffect, useCallback } from "react";
import AvatarMenu from "../../components/AvatarMenu";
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
  HamburgerMenuIcon,
  WalletIcon,
  SearchIcon,
  GearIcon,
} from "../../components/Icons";
import {
  employeeApi,
  type EmployeeOverview,
  type EmployeeProfile,
} from "../../lib/employee";
import { formatINR } from "../../lib/orgadmin";

interface EmployeeDashboardProps {
  onSignOut: () => void;
  userName?: string;
  userEmail?: string;
}

export default function EmployeeDashboard({
  onSignOut,
  userName = "Employee",
  userEmail,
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

  const loadAllData = useCallback(async () => {
    setLoading(true);
    // Promise.allSettled never rejects, so inspect every result explicitly.
    const [overviewRes, profileRes] = await Promise.allSettled([
      employeeApi.getOverview(),
      employeeApi.getProfile(),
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

  const displayName = profile?.name || userName;
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "EM";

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

              {/* Quick Settings icon */}
              <button
                type="button"
                className="icon-btn"
                aria-label="Profile Settings"
                onClick={() => handleNavigate("profile")}
              >
                <GearIcon size={20} />
              </button>

              {/* Avatar popup menu */}
              <AvatarMenu
                initials={initials}
                name={profile?.name || userName}
                email={profile?.email || userEmail}
                roleLabel="Employee"
                onOpenProfile={() => handleNavigate("profile")}
                profileLabel="My profile"
                onLogout={onSignOut}
                ariaLabel="Employee Account Menu"
              />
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
