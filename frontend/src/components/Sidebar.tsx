import { useState, useEffect, type ReactNode } from "react";
import {
  CheckCircleIcon,
  CloseIcon,
  GearIcon,
  HamburgerMenuIcon,
  HelpIcon,
  HomeNavIcon,
  LedgerNavIcon,
  PhoneIcon,
  ProfileNavIcon,
  ReportsNavIcon,
  ShieldLogo,
} from "./Icons";
import { useGateway } from "../lib/gateway";
import { useLedger } from "../lib/ledger";

export type SideId = "home" | "approval" | "history" | "profile" | "audit" | "settings" | "support" | "contact";

const MAIN: Array<{ id: SideId; label: string; icon: ReactNode }> = [
  { id: "home", label: "Home", icon: <HomeNavIcon size={20} /> },
  { id: "approval", label: "Approval", icon: <CheckCircleIcon size={20} /> },
  { id: "history", label: "History", icon: <LedgerNavIcon size={20} /> },
  { id: "profile", label: "Profile", icon: <ProfileNavIcon size={20} /> },
];
const MORE: Array<{ id: SideId; label: string; icon: ReactNode }> = [
  { id: "audit", label: "Audit Log", icon: <ReportsNavIcon size={20} /> },
  { id: "settings", label: "Settings", icon: <GearIcon size={20} /> },
  { id: "support", label: "Support", icon: <HelpIcon size={20} /> },
  { id: "contact", label: "Contact Us", icon: <PhoneIcon size={20} /> },
];

/** Responsive navigation: Left sidebar on desktop (≥1024px); 3-line hamburger menu & slide drawer on mobile/tablet. */
export default function Sidebar({
  active,
  onNavigate,
  isOrgAdmin,
  showAudit,
  onGoToOrgAdmin,
}: {
  active: SideId;
  onNavigate: (id: SideId) => void;
  isOrgAdmin?: boolean;
  showAudit?: boolean;
  onGoToOrgAdmin?: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { cfg, loading, error: gatewayError } = useGateway();
  const waiting = useLedger().payments.filter((p) => p.status === "waiting_approval").length;

  useEffect(() => {
    const handleToggle = () => setMobileOpen((prev) => !prev);
    const handleOpen = () => setMobileOpen(true);
    const handleClose = () => setMobileOpen(false);
    window.addEventListener("rv:toggle-sidebar", handleToggle);
    window.addEventListener("rv:open-sidebar", handleOpen);
    window.addEventListener("rv:close-sidebar", handleClose);
    return () => {
      window.removeEventListener("rv:toggle-sidebar", handleToggle);
      window.removeEventListener("rv:open-sidebar", handleOpen);
      window.removeEventListener("rv:close-sidebar", handleClose);
    };
  }, []);

  const handleItemClick = (id: SideId) => {
    setMobileOpen(false);
    onNavigate(id);
  };

  const item = (n: (typeof MAIN)[number]) => (
    <li key={n.id}>
      <button
        type="button"
        className={`side__item ${active === n.id ? "side__item--on" : ""}`}
        aria-current={active === n.id ? "page" : undefined}
        onClick={() => handleItemClick(n.id)}
      >
        <span className="side__icon">{n.icon}</span>
        <span>{n.label}</span>
        {n.id === "approval" && waiting > 0 && <span className="side__badge">{waiting}</span>}
      </button>
    </li>
  );

  const liveLocked = cfg?.mode === "live" && cfg.livePaymentsEnabled !== true;
  const state = gatewayError
    ? "Status unavailable"
    : loading
      ? "Checking…"
      : !cfg?.configured
        ? "Not connected"
        : liveLocked
          ? "Live keys · locked"
          : cfg.mode === "live"
            ? "Live mode"
            : "Test mode";
  const tone = gatewayError || !cfg?.configured || liveLocked ? "off" : cfg.mode === "live" ? "live" : "test";

  return (
    <>
      {/* 3-line Hamburger Menu Button for mobile/tablet (<1024px) */}
      <button
        type="button"
        className="rv-mobile-hamburger"
        aria-label="Open Navigation Menu"
        onClick={() => setMobileOpen(true)}
      >
        <HamburgerMenuIcon size={22} />
      </button>

      {/* Backdrop for mobile drawer */}
      {mobileOpen && (
        <div
          className="rv-drawer-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Navigation Drawer (slides in on mobile, sticky sidebar on desktop) */}
      <aside
        className={`side ${mobileOpen ? "side--mobile-open" : ""}`}
        aria-label="Main navigation"
      >
        <div className="side__header-row">
          <div className="side__brand">
            <span className="side__logo" aria-hidden="true"><ShieldLogo /></span>
            <div>
              <strong>Rupee Vault</strong>
              <small>Secure · Manage · Pay</small>
            </div>
          </div>
          {/* Close button visible inside mobile drawer */}
          <button
            type="button"
            className="rv-drawer-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          >
            <CloseIcon size={20} />
          </button>
        </div>

        {isOrgAdmin && onGoToOrgAdmin && (
          <div style={{ padding: "0 12px 14px" }}>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onGoToOrgAdmin();
              }}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 12,
                background: "linear-gradient(135deg, #4f46e5, #6366f1)",
                color: "#ffffff",
                border: "none",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(79, 70, 229, 0.25)",
              }}
            >
              <span>🏢</span>
              <span>Org Admin Portal</span>
            </button>
          </div>
        )}

        <nav style={{ flex: 1 }}>
          <ul className="side__list">{MAIN.map(item)}</ul>
          <p className="side__label">More</p>
          <ul className="side__list">{MORE.filter((item) => item.id !== "audit" || showAudit).map(item)}</ul>
        </nav>

        <button
          type="button"
          className={`side__gw side__gw--${tone}`}
          onClick={() => {
            setMobileOpen(false);
            onNavigate("settings");
          }}
        >
          <span className="side__dot" aria-hidden="true" />
          <span>
            <strong>Razorpay</strong>
            <small>{state}</small>
          </span>
        </button>
      </aside>
    </>
  );
}
