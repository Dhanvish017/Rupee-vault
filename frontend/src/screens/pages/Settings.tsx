import { useEffect, useState, type FormEvent } from "react";
import StatusBar from "../../components/StatusBar";
import { ChevronLeftIcon, EyeIcon, EyeOffIcon, KeyIcon } from "../../components/Icons";
import { refreshGateway, useGateway } from "../../lib/gateway";
import { disconnectGateway, saveGatewayConfig, testGateway } from "../../lib/razorpay";
import { fmtDate } from "../../data/subscriptions";
import { goTo } from "../../lib/nav";

type Notice = { kind: "ok" | "err"; text: string } | null;
const KEY_ID_RE = /^rzp_(test|live)_[A-Za-z0-9]{8,}$/;

export default function Settings({ onBack, onOpenProfile }: { onBack: () => void; onOpenProfile: () => void }) {
  const { cfg, loading, error } = useGateway();
  const [keyId, setKeyId] = useState("");
  const [secret, setSecret] = useState("");
  const [webhook, setWebhook] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | "off" | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => { if (cfg?.keyId) setKeyId(cfg.keyId); }, [cfg?.keyId]);

  const connected = !!cfg?.configured;
  const keyErr = touched && !KEY_ID_RE.test(keyId.trim()) ? "Looks like rzp_test_XXXXXXXXXXXXXX or rzp_live_XXXXXXXXXXXXXX" : null;
  const keyChanged = connected && !!cfg?.keyId && keyId.trim() !== cfg.keyId;
  const needsSecret = !connected || keyChanged;
  const secretErr = touched && needsSecret && secret.trim().length < 10 ? (keyChanged ? "You changed the Key ID - paste its matching Key Secret" : "Paste the Key Secret from the Razorpay dashboard") : null;
  const isLive = keyId.trim().startsWith("rzp_live_");

  const run = async (kind: "save" | "test" | "off", fn: () => Promise<string>) => {
    setBusy(kind);
    setNotice(null);
    try {
      setNotice({ kind: "ok", text: await fn() });
    } catch (e) {
      setNotice({ kind: "err", text: (e as Error).message });
    } finally {
      await refreshGateway();
      setBusy(null);
    }
  };

  const save = (ev: FormEvent) => {
    ev.preventDefault();
    setTouched(true);
    if (!KEY_ID_RE.test(keyId.trim()) || (needsSecret && secret.trim().length < 10)) return;
    void run("save", async () => {
      const r = await saveGatewayConfig({ keyId: keyId.trim(), keySecret: secret.trim() || undefined, webhookSecret: webhook.trim() || undefined });
      setSecret("");
      setWebhook("");
      setTouched(false);
      return `Configuration saved (${r.mode} mode). Key format checked; keys were not verified with Razorpay.`;
    });
  };

  return (
    <div className="screen screen--subs screen--settings">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back"><ChevronLeftIcon size={22} /></button>
          <div>
            <h1 className="cat-title">Settings</h1>
            <p className="subs-head-sub">Payment gateway and workspace</p>
          </div>
        </div>
      </header>

      <main className="cat-body subs-body page-body">
        <section className="set-card" aria-labelledby="rzp-h">
          <div className="set-card__head">
            <span className="set-card__icon"><KeyIcon size={22} /></span>
            <div>
              <h2 id="rzp-h">Razorpay Gateway</h2>
              <p>Saved configuration and status only. Checkout, order creation and payment verification are not enabled in this build; no money moves from this page.</p>
            </div>
            <span className={`pill ${error || !connected ? "pill--due" : cfg?.mode === "live" ? "pill--success" : "pill--waiting_approval"}`}>
              {error ? "Status unavailable" : loading ? "Checking…" : !connected ? "Not configured" : cfg?.mode === "live" ? "Live keys saved" : "Test keys saved"}
            </span>
          </div>

          {error && (
            <div className="callout callout--warn" role="alert">
              <span>Saved configuration could not be loaded: {error}. </span>
              <button type="button" className="link-btn" disabled={busy !== null} onClick={() => void refreshGateway()}>
                Gateway status unavailable — Retry
              </button>
            </div>
          )}
          <p className="callout">
            This form saves configuration through the authenticated API. No environment variables are required.
            The server validates key format and writes an audit entry; it does not contact Razorpay to verify your keys.
            Secrets are sent once and only a short fingerprint is retained — the secret is not stored or encrypted,
            and nothing secret is returned to the browser.
          </p>

          <form className="prof-form" onSubmit={save} noValidate>
            <label className="prof-field">
              <span className="field-label">Key ID</span>
              <span className={`input ${keyErr ? "input--error" : ""}`}>
                <input value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="rzp_test_XXXXXXXXXXXXXX" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" />
              </span>
              {keyErr ? <span className="prof-err">{keyErr}</span> : <span className="prof-hint">Public key - safe to show. Starts with rzp_test_ for test mode.</span>}
            </label>

            <label className="prof-field">
              <span className="field-label">Key Secret</span>
              <span className={`input ${secretErr ? "input--error" : ""}`}>
                <input
                  type={showSecret ? "text" : "password"}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={connected ? "Leave blank to keep the saved fingerprint" : "Paste your Key Secret"}
                  autoComplete="new-password"
                  spellCheck={false}
                />
                <button type="button" className="input__action" aria-label={showSecret ? "Hide secret" : "Show secret"} onClick={() => setShowSecret((v) => !v)}>
                  {showSecret ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                </button>
              </span>
              {secretErr ? <span className="prof-err">{secretErr}</span> : <span className="prof-hint">Only a short fingerprint (first 16 hex characters of SHA-256) is retained. The secret itself is not stored or encrypted, and is never sent back to the browser.</span>}
            </label>

            <label className="prof-field">
              <span className="field-label">Webhook secret (optional)</span>
              <span className="input">
                <input type="password" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder={cfg?.webhookConfigured ? "Leave blank to keep the saved fingerprint" : "Optional secret (fingerprint only)"} autoComplete="new-password" spellCheck={false} />
              </span>
            </label>

            {isLive && (
              <p className="callout callout--warn">
                <span>
                  <strong>Live keys are configuration only here.</strong>{" "}
                  {cfg?.livePaymentsEnabled
                    ? "This status flag is reported by the server, but this build still has no Razorpay money flow."
                    : "Payment creation and verification are disabled in this deployment (HTTP 501). No money moves through this screen."}
                </span>
              </p>
            )}

            <div className="prof-actions">
              <button type="submit" className="btn btn--primary" disabled={busy !== null}>{busy === "save" ? "Saving…" : connected ? "Update configuration" : "Save configuration"}</button>
              {connected && (
                <button type="button" className="btn btn--outline" disabled={busy !== null} onClick={() => void run("test", async () => { await testGateway(); return "Format check passed and audit entry written. Razorpay was not contacted and keys were not verified."; })}>
                  {busy === "test" ? "Checking…" : "Test connection"}
                </button>
              )}
              <span className="prof-hint">Test connection checks the saved key format and writes an audit entry; it does not contact Razorpay.</span>
            </div>
            {notice && <p className={`callout ${notice.kind === "err" ? "callout--warn" : "callout--ok"}`} role="status">{notice.text}</p>}
          </form>

          {connected && (
            <dl className="breakup breakup--card">
              <div><dt>Saved key ID</dt><dd className="mono">{cfg?.keyId}</dd></div>
              <div><dt>Configuration saved at</dt><dd>{cfg?.verifiedAt ? fmtDate(cfg.verifiedAt) : "Not yet"} (not a Razorpay verification)</dd></div>
              <div><dt>Webhook secret</dt><dd>{cfg?.webhookConfigured ? "Fingerprint saved" : "Not set"}</dd></div>
            </dl>
          )}

          <details className="how">
            <summary>How do I get my keys?</summary>
            <ol>
              <li>Create a free account at razorpay.com and log in to the Dashboard.</li>
              <li>Switch the toggle at the top to <strong>Test Mode</strong>.</li>
              <li>Go to <strong>Account &amp; Settings → API Keys → Generate Test Key</strong>.</li>
              <li>Copy the <strong>Key ID</strong> and <strong>Key Secret</strong> into the form above (the secret is shown only once).</li>
              <li>Save the configuration. The server checks the format and records an audit entry; it does not verify with Razorpay.</li>
              <li>Live keys may be saved here for status, but this build does not enable any Razorpay payment flow.</li>
            </ol>
          </details>

          <details className="how">
            <summary>About the webhook secret</summary>
            <p>The optional webhook secret is sent through the same API and reduced to a short fingerprint. No webhook endpoint is implemented in this build, and no webhook event moves money or confirms a payment here.</p>
          </details>

          {connected && (
            <button type="button" className="link-btn link-btn--danger" disabled={busy !== null} onClick={() => { if (window.confirm("Remove the saved Razorpay configuration? This only clears the saved gateway settings.")) void run("off", async () => { await disconnectGateway(); return "Saved Razorpay configuration removed."; }); }}>
              Remove saved configuration
            </button>
          )}
        </section>

        <section className="set-card">
          <h2>Workspace</h2>
          <ul className="set-links">
            <li><button type="button" onClick={onOpenProfile}><span><strong>Company profile</strong><small>Name, GSTIN, PAN, contact details</small></span><span aria-hidden="true">›</span></button></li>
            <li><button type="button" onClick={() => goTo("approval")}><span><strong>Approvals</strong><small>Payments above ₹1,00,000, salary and security-agency payments need a second approver</small></span><span aria-hidden="true">›</span></button></li>
            <li><button type="button" onClick={() => goTo("support")}><span><strong>Support &amp; FAQs</strong><small>Answers about gateway status and setup</small></span><span aria-hidden="true">›</span></button></li>
            <li><button type="button" onClick={() => goTo("contact")}><span><strong>Contact us</strong><small>Reach the team about gateway configuration</small></span><span aria-hidden="true">›</span></button></li>
          </ul>
        </section>

        <section className="set-card">
          <h2>Company data</h2>
          <p className="subs-note" style={{ marginTop: 0 }}>
            Company records are read from and written through the authenticated FastAPI endpoint <span className="mono">/api/company/data</span>.
            Sign-in uses a Bearer JWT kept in browser <span className="mono">sessionStorage</span> — not an HTTPOnly cookie — so it ends with the browser session.
            This page makes no encryption-at-rest claim; clearing browser storage does not delete server-side company data.
          </p>
        </section>
      </main>
    </div>
  );
}
