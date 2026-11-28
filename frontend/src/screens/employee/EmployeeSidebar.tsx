import type { ReactNode } from "react";
import {
  ShieldLogo,
  HomeNavIcon,
  BookIcon,
  WalletIcon,
  CameraIcon,
  HistoryNavIcon,
  ChartIcon,
  BellIcon,
  ProfileNavIcon,
  HelpIcon,
  PhoneIcon,
  CloseIcon,
} from "../../components/Icons";

export type EmployeePage =
  | "overview"
  | "policies"
  | "wallet"
  | "scan-pay"
  | "transactions"
  | "spending"
  | "notifications"
  | "profile"
  | "support"
  | "contact";

interface EmployeeSidebarProps {
  activePage: EmployeePage;
  onNavigate: (page: EmployeePage) => void;
  onLogout: () => void;
  employeeName?: string;
  employeeId?: string;
  mobileOpen?: boolean;
  onCloseMobileNav?: () => void;
}

interface NavItem {
  id: EmployeePage;
  label: string;
  icon: ReactNode;
}

const TREASURY_ITEMS: NavItem[] = [
  { id: "overview", label: "Dashboard", icon: <HomeNavIcon size={20} /> },
  { id: "policies", label: "My Policies", icon: <BookIcon size={20} /> },
  { id: "wallet", label: "My Wallet", icon: <WalletIcon size={20} /> },
  { id: "scan-pay", label: "Scan & Pay", icon: <CameraIcon size={20} /> },
];

const RECORDS_ITEMS: NavItem[] = [
  { id: "transactions", label: "Transactions", icon: <HistoryNavIcon size={20} /> },
  { id: "spending", label: "Spending Analytics", icon: <ChartIcon size={20} /> },
  { id: "notifications", label: "Notifications", icon: <BellIcon size={20} /> },
];

const ACCOUNT_ITEMS: NavItem[] = [
  { id: "profile", label: "Profile", icon: <ProfileNavIcon size={20} /> },
  { id: "support", label: "Support", icon: <HelpIcon size={20} /> },
  { id: "contact", label: "Contact Us", icon: <PhoneIcon size={20} /> },
];

export default function EmployeeSidebar({
  activePage,
  onNavigate,
  onLogout,
  employeeName = "Employee",
  employeeId = "ID unavailable",
  mobileOpen = false,
  onCloseMobileNav,
}: EmployeeSidebarProps) {
  const handleItemClick = (id: EmployeePage) => {
    onNavigate(id);
    onCloseMobileNav?.();
  };

  const renderItem = (item: NavItem) => {
    const isActive = activePage === item.id;
    return (
      <li key={item.id}>
        <button
          type="button"
          className={`side__item ${isActive ? "side__item--on" : ""}`}
          aria-current={isActive ? "page" : undefined}
          onClick={() => handleItemClick(item.id)}
        >
          <span className="side__icon">{item.icon}</span>
          <span>{item.label}</span>
        </button>
      </li>
    );
  };

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="rv-drawer-backdrop"
          onClick={onCloseMobileNav}
          aria-hidden="true"
        />
      )}

      {/* Exactly Same Sidebar Layout, Classes & Design as Super Admin */}
      <aside
        className={`side ${mobileOpen ? "side--mobile-open" : ""}`}
        aria-label="Employee Navigation"
      >
        {/* Brand Header */}
        <div className="side__header-row">
          <div className="side__brand">
            <span className="side__logo" aria-hidden="true">
              <ShieldLogo />
            </span>
            <div>
              <strong>Rupee Vault</strong>
              <small>Employee Portal</small>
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

        {/* Grouped Navigation matching Super Admin & Org Admin */}
        <nav style={{ flex: 1 }}>
          <p className="side__label" style={{ marginTop: 4 }}>
            Personal Treasury & Allowance
          </p>
          <ul className="side__list">{TREASURY_ITEMS.map(renderItem)}</ul>

          <p className="side__label">Records & Analytics</p>
          <ul className="side__list">{RECORDS_ITEMS.map(renderItem)}</ul>

          <p className="side__label">Account & Help</p>
          <ul className="side__list">{ACCOUNT_ITEMS.map(renderItem)}</ul>
        </nav>

        {/* Sleek Integrated Employee Status & Sign Out at Bottom */}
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
                {employeeName}
              </strong>
              <small style={{ color: "#d0d4ff", fontSize: 10, display: "block" }}>
                {employeeId} &bull; Active
              </small>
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
