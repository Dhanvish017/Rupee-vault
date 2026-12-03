import type { ReactNode } from "react";
import type { AdminPage } from "./AdminDashboard";
import {
  ShieldLogo,
  HomeNavIcon,
  BuildingIcon,
  BriefcaseIcon,
  WalletIcon,
  CardIcon,
  BookIcon,
  HelpIcon,
  ReportsNavIcon,
  GearIcon,
  CloseIcon,
} from "../../components/Icons";

interface AdminSidebarProps {
  activePage: AdminPage;
  onNavigate: (page: AdminPage) => void;
  onLogout: () => void;
  mobileOpen?: boolean;
  onCloseMobileNav?: () => void;
}

interface NavItem {
  id: AdminPage;
  label: string;
  icon: ReactNode;
}

const CORE_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: <HomeNavIcon size={20} /> },
  { id: "onboarding", label: "Company Onboarding", icon: <BuildingIcon size={20} /> },
  { id: "organizations", label: "Organizations", icon: <BriefcaseIcon size={20} /> },
];

const MANAGEMENT_ITEMS: NavItem[] = [
  { id: "admins", label: "Organization Admins", icon: <BriefcaseIcon size={20} /> },
  { id: "plans", label: "Subscription Plans", icon: <WalletIcon size={20} /> },
  { id: "subscriptions", label: "Subscriptions", icon: <CardIcon size={20} /> },
];

const SYSTEM_ITEMS: NavItem[] = [
  { id: "tickets", label: "Tickets", icon: <HelpIcon size={20} /> },
  { id: "audit", label: "Audit Logs", icon: <BookIcon size={20} /> },
  { id: "reports", label: "Reports & Analytics", icon: <ReportsNavIcon size={20} /> },
  { id: "settings", label: "Settings", icon: <GearIcon size={20} /> },
];

export default function AdminSidebar({
  activePage,
  onNavigate,
  onLogout,
  mobileOpen = false,
  onCloseMobileNav,
}: AdminSidebarProps) {
  const handleItemClick = (id: AdminPage) => {
    onNavigate(id);
    onCloseMobileNav?.();
  };

  const renderItem = (item: NavItem) => (
    <li key={item.id}>
      <button
        type="button"
        className={`side__item ${activePage === item.id ? "side__item--on" : ""}`}
        aria-current={activePage === item.id ? "page" : undefined}
        onClick={() => handleItemClick(item.id)}
      >
        <span className="side__icon">{item.icon}</span>
        <span>{item.label}</span>
      </button>
    </li>
  );

  return (
    <>
      {mobileOpen && (
        <div
          className="rv-drawer-backdrop"
          onClick={onCloseMobileNav}
          aria-hidden="true"
        />
      )}

      <aside
        className={`side ${mobileOpen ? "side--mobile-open" : ""}`}
        aria-label="Super Admin Navigation"
      >
        <div className="side__header-row">
          <div className="side__brand">
            <span className="side__logo" aria-hidden="true">
              <ShieldLogo />
            </span>
            <div>
              <strong>Rupee Vault</strong>
              <small>Secure · Manage · Pay</small>
            </div>
          </div>
          {onCloseMobileNav && (
            <button
              type="button"
              className="rv-drawer-close"
              onClick={onCloseMobileNav}
              aria-label="Close menu"
            >
              <CloseIcon size={20} />
            </button>
          )}
        </div>

        <nav style={{ flex: 1 }}>
          <p className="side__label" style={{ marginTop: 8 }}>Core Platform</p>
          <ul className="side__list">{CORE_ITEMS.map(renderItem)}</ul>

          <p className="side__label">Management</p>
          <ul className="side__list">{MANAGEMENT_ITEMS.map(renderItem)}</ul>

          <p className="side__label">System & Audit</p>
          <ul className="side__list">{SYSTEM_ITEMS.map(renderItem)}</ul>
        </nav>

        <div
          className="side__gw side__gw--live"
          style={{
            cursor: "default",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 10px",
            marginTop: "auto",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
            <span className="side__dot" aria-hidden="true" />
            <div>
              <strong style={{ fontSize: 12, display: "block" }}>Super Admin Core</strong>
              <small style={{ color: "#d0d4ff", fontSize: 10, display: "block" }}>Platform Online</small>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onCloseMobileNav?.();
              onLogout();
            }}
            title="Sign out"
            style={{
              background: "rgba(255, 255, 255, 0.12)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              color: "#ffffff",
              borderRadius: "6px",
              padding: "4px 8px",
              fontSize: "11px",
              fontWeight: 600,
              cursor: "pointer",
              marginLeft: "6px",
              flexShrink: 0,
              transition: "background 0.15s",
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
