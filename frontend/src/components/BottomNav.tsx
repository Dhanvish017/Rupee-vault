import type { ReactNode } from "react";
import { HomeNavIcon, LedgerNavIcon, ProfileNavIcon, ReportsNavIcon, ScanIcon } from "./Icons";

export type NavId = "home" | "history" | "approval" | "profile";

const ITEMS: Array<{ id: NavId; label: string; icon: ReactNode }> = [
  { id: "home", label: "Home", icon: <HomeNavIcon /> },
  { id: "history", label: "History", icon: <LedgerNavIcon /> },
  { id: "approval", label: "Approval", icon: <ReportsNavIcon /> },
  { id: "profile", label: "Profile", icon: <ProfileNavIcon /> },
];

interface BottomNavProps {
  active?: NavId;
  onNavigate: (id: NavId) => void;
  onScan?: () => void;
}

/** Floating bottom bar: Home, History, [scan], Approval, Profile - with the blue/violet wave behind it. */
export default function BottomNav({ active = "home", onNavigate, onScan }: BottomNavProps) {
  const button = (n: (typeof ITEMS)[number]) => (
    <button
      key={n.id}
      type="button"
      className={`nav-item ${active === n.id ? "nav-item--active" : ""}`}
      onClick={() => onNavigate(n.id)}
      aria-current={active === n.id ? "page" : undefined}
    >
      <span className="nav-item__icon">{n.icon}</span>
      <span className="nav-item__label">{n.label}</span>
    </button>
  );

  return (
    <>
      <div className="nav-wave" aria-hidden="true" />
      <nav className="bottom-nav" aria-label="Primary">
        {ITEMS.slice(0, 2).map(button)}
        <button
          type="button"
          className="scan-btn"
          aria-label="Scan QR to pay"
          onClick={onScan}
        >
          <ScanIcon />
        </button>
        {ITEMS.slice(2).map(button)}
      </nav>
    </>
  );
}
