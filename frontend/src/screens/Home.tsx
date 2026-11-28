import StatusBar from "../components/StatusBar";
import BottomNav, { type NavId } from "../components/BottomNav";
import { CATEGORIES, HOME_VISIBLE_COUNT } from "../data/categories";
import { spentInMonth, useLedger } from "../lib/ledger";
import { refreshGateway, useGateway } from "../lib/gateway";
import { goTo } from "../lib/nav";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  BarsIcon,
  BellIcon,
  CheckIcon,
  ChevronDownIcon,
  GearIcon,
  HamburgerMenuIcon,
} from "../components/Icons";

interface Activity {
  id: string;
  title: string;
  mark: string;
  amount: number;
  status: string;
}

const formatINR = (n: number) => `₹${n.toLocaleString("en-IN")}`;

interface HomeProps {
  onSeeAllCategories: () => void;
  onOpenProfile: () => void;
  onSignOut: () => void;
  onSelectCategory?: (id: string) => void;
  onNavigate: (id: NavId) => void;
  onScan?: () => void;
  userName: string;
  initials: string;
  company: string;
  onGoToOrgAdmin?: () => void;
  onGoToVendorPortal?: () => void;
}

export default function Home({
  onSeeAllCategories,
  onOpenProfile,
  onSignOut,
  onSelectCategory,
  onNavigate,
  onScan,
  userName,
  initials,
  company,
  onGoToOrgAdmin,
  onGoToVendorPortal,
}: HomeProps) {
  const visibleActions = CATEGORIES.slice(0, HOME_VISIBLE_COUNT);
  const { cfg, loading, error } = useGateway();

  // everything below comes from real payments - nothing is pre-filled
  const ledger = useLedger();
  const now = new Date();
  const paid = ledger.payments.filter((p) => p.status === "success");
  const spent = spentInMonth(ledger, now) / 100;
  const spentPrev = spentInMonth(ledger, new Date(now.getFullYear(), now.getMonth() - 1, 1)) / 100;
  const changePercent = spentPrev > 0 ? Math.round(((spent - spentPrev) / spentPrev) * 100) : null;
  const activities: Activity[] = paid.slice(0, 5).map((p) => ({
    id: p.id,
    title: `${p.payeeName} - ${p.title}`,
    mark: p.payeeMark,
    amount: Math.round(p.totalPaise / 100),
    status: "Paid successfully",
  }));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good Morning," : hour < 17 ? "Good Afternoon," : "Good Evening,";

  return (
    <div className="screen screen--home">
      <header className="hero">
        <StatusBar light />
        <div className="hero__row">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button
              type="button"
              className="rv-hero-hamburger"
              aria-label="Open Navigation Menu"
              onClick={() => window.dispatchEvent(new CustomEvent("rv:open-sidebar"))}
            >
              <HamburgerMenuIcon size={22} />
            </button>
            <div>
              <p className="hero__greeting">{greeting}</p>
              <h1 className="hero__name">
                {userName} <span aria-hidden="true">👋</span>
              </h1>
            </div>
          </div>
          <div className="hero__right">
            <button type="button" className="icon-btn" aria-label="Notifications" onClick={() => onNavigate("approval")}>
              <BellIcon size={22} />
            </button>
            <button type="button" className="icon-btn" aria-label="Settings" onClick={() => goTo("settings")}>
              <GearIcon size={22} />
            </button>
            <button type="button" className="avatar" aria-label={`${userName} - company profile`} onClick={onOpenProfile}>
              {initials}
            </button>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
          <button type="button" className="company" onClick={onOpenProfile}>
            {company || "Add company details"} <ChevronDownIcon size={16} />
          </button>
          {onGoToOrgAdmin && (
            <button
              type="button"
              onClick={onGoToOrgAdmin}
              style={{
                background: "rgba(255, 255, 255, 0.22)",
                color: "#ffffff",
                border: "1px solid rgba(255, 255, 255, 0.4)",
                padding: "6px 14px",
                borderRadius: 20,
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                backdropFilter: "blur(4px)",
              }}
            >
              <span>🏢</span> Org Admin Portal
            </button>
          )}
          {onGoToVendorPortal && (
            <button
              type="button"
              onClick={onGoToVendorPortal}
              style={{
                background: "rgba(255, 255, 255, 0.22)",
                color: "#ffffff",
                border: "1px solid rgba(255, 255, 255, 0.4)",
                padding: "6px 14px",
                borderRadius: 20,
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                backdropFilter: "blur(4px)",
              }}
            >
              <span>🧾</span> Vendor &amp; escrow portal
            </button>
          )}
        </div>
        <button type="button" className="hero__logout" onClick={onSignOut}>
          Sign out
        </button>
      </header>

      <main className="home-body">
        <section className="summary-card" aria-label="Total expenses this month">
          <div>
            <p className="summary-card__label">Total Expenses (This Month)</p>
            <div className="summary-card__row">
              <span className="summary-card__amount">{formatINR(spent)}</span>
              {changePercent !== null && (
                <span className="chip">
                  <ArrowUpIcon size={12} strokeWidth={2.5} style={changePercent < 0 ? { transform: "rotate(180deg)" } : undefined} /> {Math.abs(changePercent)}%
                </span>
              )}
            </div>
          </div>
          <div className="summary-card__icon">
            <BarsIcon size={22} />
          </div>
        </section>

        {error ? (
          <button type="button" className="gateway-banner" onClick={() => void refreshGateway()}>
            <strong>Gateway status unavailable — Retry</strong>
            <span>The saved Razorpay configuration could not be loaded. Try again; no payment status is implied.</span>
          </button>
        ) : !loading && !cfg?.configured ? (
          <button type="button" className="gateway-banner" onClick={() => goTo("settings")}>
            <strong>Save Razorpay configuration in Settings</strong>
            <span>No gateway keys are saved yet. This build stores configuration/status only.</span>
          </button>
        ) : null}

        <div className="home-grid">
          <section className="home-col home-col--actions" aria-label="Quick actions">
            <div className="section-head">
              <h2>Quick Actions</h2>
              <button type="button" className="see-all" onClick={onSeeAllCategories}>
                See All <ArrowRightIcon size={18} />
              </button>
            </div>

            <div className="actions">
              {visibleActions.map((a) => (
                <button key={a.id} type="button" className="action" onClick={() => onSelectCategory?.(a.id)}>
                  {a.icon}
                  <span>{a.label}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="home-col home-col--activity" aria-label="Recent activity">
            <div className="section-head section-head--activity">
              <h2>Recent Activity</h2>
              <button type="button" className="see-all" onClick={() => onNavigate("history")}>
                See All <ArrowRightIcon size={18} />
              </button>
            </div>

            {activities.length === 0 && <p className="cat-empty">No payments yet. Your paid bills and invoices will show up here.</p>}
            <ul className="activity-list">
              {activities.map((a) => (
                <li key={a.id} className="activity">
                  <div className="activity__icon">
                    <span className="activity__mark">{a.mark}</span>
                  </div>
                  <div className="activity__text">
                    <p className="activity__title">{a.title}</p>
                    <p className="activity__amount">{formatINR(a.amount)}</p>
                    <p className="activity__status">{a.status}</p>
                  </div>
                  <span className="activity__badge" aria-label="Success">
                    <CheckIcon size={14} strokeWidth={3} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>

      <BottomNav active="home" onNavigate={onNavigate} onScan={onScan} />
    </div>
  );
}
