import type { ReactNode } from "react";
import {
  ShieldLogo,
  HomeNavIcon,
  ProfileNavIcon,
  BriefcaseIcon,
  WalletIcon,
  BankIcon,
  ReportsNavIcon,
  PlugIcon,
  BookIcon,
  CardIcon,
  GearIcon,
  HelpIcon,
  PhoneIcon,
  CloseIcon,
} from "../../../components/Icons";

export type OrgAdminPage =
  | "dashboard"
  | "employees"
  | "finance"
  | "wallets"
  | "vendors"
  | "corporate_budget"
  | "services"
  | "reports"
  | "subscription"
  | "settings"
  | "support"
  | "contact";

interface OrgAdminSidebarProps {
  activePage: OrgAdminPage;
  onNavigate: (page: OrgAdminPage) => void;
  onLogout: () => void;
  orgName?: string;
  mobileOpen?: boolean;
  onCloseMobileNav?: () => void;
}

interface NavItem {
  id: OrgAdminPage;
  label: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: <HomeNavIcon size={20} /> },
  { id: "employees", label: "Users / Employees", icon: <ProfileNavIcon size={20} /> },
  { id: "finance", label: "Finance Team", icon: <BriefcaseIcon size={20} /> },
  { id: "wallets", label: "Wallets", icon: <WalletIcon size={20} /> },
  { id: "vendors", label: "Vendors", icon: <BankIcon size={20} /> },
  { id: "corporate_budget", label: "Corporate Budget", icon: <ReportsNavIcon size={20} /> },
  { id: "services", label: "Services", icon: <PlugIcon size={20} /> },
  { id: "reports", label: "Reports", icon: <BookIcon size={20} /> },
  { id: "subscription", label: "Subscription", icon: <CardIcon size={20} /> },
  { id: "settings", label: "Settings", icon: <GearIcon size={20} /> },
  { id: "support", label: "Support", icon: <HelpIcon size={20} /> },
  { id: "contact", label: "Contact Us", icon: <PhoneIcon size={20} /> },
];

export default function OrgAdminSidebar({
  activePage,
  onNavigate,
  onLogout,
  orgName = "Organization",
  mobileOpen = false,
  onCloseMobileNav,
}: OrgAdminSidebarProps) {
  const handleItemClick = (id: OrgAdminPage) => {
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
        aria-label="Organization Admin Navigation"
      >
        <div className="side__header-row">
          <div className="side__brand">
            <span className="side__logo" aria-hidden="true">
              <ShieldLogo />
            </span>
            <div>
              <strong>Rupee Vault</strong>
              <small>Org Admin Console</small>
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
          <p className="side__label" style={{ marginTop: 4 }}>Operations & Controls</p>
          <ul className="side__list">{NAV_ITEMS.slice(0, 7).map(renderItem)}</ul>

          <p className="side__label">Platform & Services</p>
          <ul className="side__list">{NAV_ITEMS.slice(7, 10).map(renderItem)}</ul>

          <p className="side__label">Help & Support</p>
          <ul className="side__list">{NAV_ITEMS.slice(10).map(renderItem)}</ul>
        </nav>

        {/* Sleek Integrated Organization Status & Sign Out at Bottom */}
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
            <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              <strong style={{ fontSize: 12, display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
                {orgName}
              </strong>
              <small style={{ color: "#d0d4ff", fontSize: 10, display: "block" }}>Verified Portal</small>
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
