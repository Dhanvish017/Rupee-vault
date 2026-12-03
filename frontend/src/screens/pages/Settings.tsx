import { useState } from "react";
import StatusBar from "../../components/StatusBar";
import { BookIcon, ChevronLeftIcon, GearIcon } from "../../components/Icons";
import { refreshCompanyData } from "../../lib/companyData";
import { goTo } from "../../lib/nav";

const PREFS_KEY = "eruppee.general_settings.v1";

interface GeneralPrefs {
  paymentAlerts: boolean;
  confirmBeforePay: boolean;
  compactReceipts: boolean;
}

function loadPrefs(): GeneralPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return {
      paymentAlerts: raw.paymentAlerts ?? true,
      confirmBeforePay: raw.confirmBeforePay ?? true,
      compactReceipts: raw.compactReceipts ?? false,
    };
  } catch {
    return { paymentAlerts: true, confirmBeforePay: true, compactReceipts: false };
  }
}

export default function Settings({ onBack, onOpenProfile }: { onBack: () => void; onOpenProfile: () => void }) {
  const [prefs, setPrefs] = useState<GeneralPrefs>(loadPrefs);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const updatePref = (key: keyof GeneralPrefs) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });
    setStatusMsg("General preference updated.");
  };

  const handleSyncData = async () => {
    setSyncing(true);
    setStatusMsg(null);
    try {
      await refreshCompanyData();
      setStatusMsg("Workspace records synced with the server.");
    } catch (e) {
      setStatusMsg((e as Error).message || "Could not refresh workspace data.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="screen screen--subs screen--settings">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
            <ChevronLeftIcon size={22} />
          </button>
          <div>
            <h1 className="cat-title">Settings</h1>
            <p className="subs-head-sub">General settings and workspace</p>
          </div>
        </div>
      </header>

      <main className="cat-body subs-body page-body">
        <section className="set-card" aria-labelledby="general-settings-h">
          <div className="set-card__head">
            <span className="set-card__icon"><GearIcon size={22} /></span>
            <div>
              <h2 id="general-settings-h">General Settings</h2>
              <p>Quick workspace controls, notification preferences, and data management.</p>
            </div>
          </div>

          <div className="prof-actions">
            <button type="button" className="btn btn--primary" onClick={onOpenProfile}>
              Edit Company Profile
            </button>
            <button type="button" className="btn btn--outline" disabled={syncing} onClick={() => void handleSyncData()}>
              {syncing ? "Syncing…" : "Sync Workspace Data"}
            </button>
            <button type="button" className="btn btn--outline" onClick={() => goTo("history")}>
              Payment History
            </button>
            <button type="button" className="btn btn--outline" onClick={() => goTo("audit")}>
              Audit Log
            </button>
          </div>

          <ul className="set-links">
            <li>
              <button type="button" onClick={() => updatePref("paymentAlerts")}>
                <span>
                  <strong>Payment &amp; approval alerts</strong>
                  <small>Show toast and status banners when payments or policies change</small>
                </span>
                <span className={`pill ${prefs.paymentAlerts ? "pill--success" : "pill--due"}`}>
                  {prefs.paymentAlerts ? "Enabled" : "Muted"}
                </span>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => updatePref("confirmBeforePay")}>
                <span>
                  <strong>Confirm before checkout</strong>
                  <small>Review payee bank details and totals before opening payment</small>
                </span>
                <span className={`pill ${prefs.confirmBeforePay ? "pill--success" : "pill--waiting_approval"}`}>
                  {prefs.confirmBeforePay ? "Enabled" : "Off"}
                </span>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => updatePref("compactReceipts")}>
                <span>
                  <strong>Receipt detail view</strong>
                  <small>Display concise summaries or expanded line items in receipts</small>
                </span>
                <span className="pill pill--waiting_approval">
                  {prefs.compactReceipts ? "Compact" : "Detailed"}
                </span>
              </button>
            </li>
          </ul>

          {statusMsg && (
            <p className="callout" role="status" style={{ marginBottom: 0 }}>
              {statusMsg}
            </p>
          )}
        </section>

        <section className="set-card">
          <div className="set-card__head">
            <span className="set-card__icon"><BookIcon size={20} /></span>
            <div>
              <h2>Session &amp; Data</h2>
              <p>Authenticated API session and SQLite storage behavior.</p>
            </div>
          </div>
          <p className="subs-note" style={{ marginTop: 0 }}>
            Company records, providers, and payments are synced through the authenticated <span className="mono">/api/company/data</span> API.
            Authentication uses a Bearer JWT in browser <span className="mono">sessionStorage</span> so your session clears automatically when closing the browser.
          </p>
        </section>
      </main>
    </div>
  );
}
