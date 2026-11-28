import { useState, useEffect, useCallback } from "react";
import AdminSidebar from "./AdminSidebar";
import AdminOverview from "./pages/AdminOverview";
import AdminOnboarding from "./pages/AdminOnboarding";
import AdminOrganizations from "./pages/AdminOrganizations";
import AdminOrgAdmins from "./pages/AdminOrgAdmins";
import AdminSubscriptionPlans from "./pages/AdminSubscriptionPlans";
import AdminSubscriptions from "./pages/AdminSubscriptions";
import AdminAudit from "./pages/AdminAudit";
import AdminReports from "./pages/AdminReports";
import AdminSettings from "./pages/AdminSettings";
import {
  BellIcon,
  GearIcon,
  ChevronDownIcon,
  HamburgerMenuIcon,
} from "../../components/Icons";
import {
  fetchSuperAdminDashboardStats,
  type SuperAdminDashboardStats,
} from "../../lib/superadmin";

export type AdminPage =
  | "dashboard"
  | "onboarding"
  | "organizations"
  | "admins"
  | "plans"
  | "subscriptions"
  | "audit"
  | "reports"
  | "settings";

export interface PlatformStats {
  totalCompanies: number;
  activeCompanies: number;
  suspendedCompanies: number;
  inactiveCompanies: number;
  totalUsers: number;
  totalTransactions: number;
  totalFundsPaise: number;
  totalExpensesPaise: number;
  successRate: number;
  failedRate: number;
  companies: CompanyInfo[];
  recentActivities: ActivityItem[];
  spendingCategories: SpendingCategory[];
  monthlyData: MonthlyData[];
}

export interface CompanyInfo {
  id: string;
  name: string;
  createdAt: string;
  userCount: number;
  totalPaymentsPaise: number;
  status: "active" | "suspended" | "inactive";
}

export interface ActivityItem {
  id: string;
  title: string;
  description: string;
  time: string;
  icon: string;
  color: string;
}

export interface SpendingCategory {
  name: string;
  percentage: number;
  color: string;
}

export interface MonthlyData {
  month: string;
  funds: number;
  expenses: number;
}

/** Extract the real API error instead of hiding it behind a generic message. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  return "The request failed. Please try again.";
}

/** Shared visible error + retry state for super-admin data loads and actions. */
export function LoadError({
  message,
  onRetry,
  label = "Unable to load data",
  retryLabel = "Retry",
}: {
  message: string;
  onRetry: () => void;
  label?: string;
  retryLabel?: string;
}) {
  return (
    <div
      className="admin-card"
      role="alert"
      style={{
        padding: "1.25rem",
        marginBottom: "1.5rem",
        border: "1px solid #fecaca",
        background: "#fff7f7",
      }}
    >
      <strong style={{ color: "#991b1b", display: "block", marginBottom: 6 }}>{label}</strong>
      <p style={{ color: "#b91c1c", fontSize: "0.9rem", margin: "0 0 12px" }}>{message}</p>
      <button type="button" className="admin-btn admin-btn--secondary" onClick={onRetry}>
        {retryLabel}
      </button>
    </div>
  );
}

interface AdminDashboardProps {
  onLogout: () => void;
}

export default function AdminDashboard({ onLogout }: AdminDashboardProps) {
  const [page, setPage] = useState<AdminPage>("dashboard");
  const [stats, setStats] = useState<SuperAdminDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Single source of dashboard/overview statistics: /api/superadmin/dashboard-stats.
  // Reports fetches its own legacy financial aggregates because only that route
  // exposes funds, expenses, spending categories and the companies CSV dataset.
  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSuperAdminDashboardStats();
      setStats(data);
    } catch (err) {
      setStats(null);
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleLogout = () => {
    onLogout();
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning," : hour < 17 ? "Good Afternoon," : "Good Evening,";

  return (
    <div className="admin-shell">
      <AdminSidebar
        activePage={page}
        onNavigate={setPage}
        onLogout={handleLogout}
        mobileOpen={mobileNavOpen}
        onCloseMobileNav={() => setMobileNavOpen(false)}
      />
      <div className="admin-main">
        {/* Exact Hero Header with Rupee Vault Purple Gradient & Wave */}
        <header className="hero hero--admin">
          <div className="hero__row">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button
                type="button"
                className="admin-hamburger-btn"
                aria-label="Open Super Admin Navigation"
                onClick={() => setMobileNavOpen(true)}
              >
                <HamburgerMenuIcon size={24} />
              </button>
              <div>
                <p className="hero__greeting">{greeting}</p>
                <h1 className="hero__name">
                  Super Admin <span aria-hidden="true">👋</span>
                </h1>
              </div>
            </div>
            <div className="hero__right">
              <button
                type="button"
                className="icon-btn"
                aria-label="Audit Logs & Notifications"
                onClick={() => setPage("audit")}
              >
                <BellIcon size={20} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Platform Settings"
                onClick={() => setPage("settings")}
              >
                <GearIcon size={20} />
              </button>
              <div className="avatar" aria-label="Super Admin Profile">
                SA
              </div>
              <button type="button" className="hero__logout" onClick={handleLogout}>
                Sign out
              </button>
            </div>
          </div>
          <div className="company" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "default" }}>
            <span>Rupee Vault Platform Core</span> <ChevronDownIcon size={16} />
          </div>
        </header>

        <div className="admin-content">
          {page === "dashboard" && (
            <AdminOverview
              onNavigate={setPage}
              stats={stats}
              loading={loading}
              error={error}
              onRetry={loadStats}
            />
          )}
          {page === "onboarding" && <AdminOnboarding onSuccess={() => setPage("organizations")} />}
          {page === "organizations" && <AdminOrganizations onSelectOnboard={() => setPage("onboarding")} />}
          {page === "admins" && <AdminOrgAdmins />}
          {page === "plans" && <AdminSubscriptionPlans />}
          {page === "subscriptions" && <AdminSubscriptions />}
          {page === "audit" && <AdminAudit />}
          {page === "reports" && <AdminReports />}
          {page === "settings" && <AdminSettings />}
        </div>
      </div>
    </div>
  );
}
