import { useState, useEffect } from "react";
import { apiRequest, currentUser } from "../../../lib/auth";

interface HealthStatus {
  ok: boolean;
  configured: boolean;
  mode: string | null;
  webhookConfigured: boolean;
  livePaymentsEnabled: boolean;
  database?: { connected: boolean; engine?: string };
}

export default function AdminSettings() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState("");
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setHealthError(null);
    setIdentityError(null);
    Promise.all([
      apiRequest<HealthStatus>("/api/health").catch((e: Error) => {
        setHealthError(e.message || "Health check failed");
        return null;
      }),
      currentUser().catch((e: Error) => {
        setIdentityError(e.message || "Session lookup failed");
        return null;
      }),
    ])
      .then(([h, u]) => {
        setHealth(h);
        if (u?.user?.email) setAdminEmail(u.user.email);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  if (loading) {
    return <div className="admin-loading">Loading platform configuration…</div>;
  }

  const unavailable = "Gateway status unavailable — Retry";
  const status = (value: string) => (healthError || !health ? unavailable : value);
  const retryLabel = healthError ? unavailable : "Session lookup failed — Retry";

  const sections = [
    {
      title: "Platform Administration",
      icon: "⚙️",
      items: [
        { label: "Platform Name", value: "Rupee Vault" },
        { label: "Super Admin Email", value: identityError ? "Session unavailable — Retry" : adminEmail || "No email reported" },
        { label: "Session Security", value: "Bearer JWT in browser sessionStorage (not an HTTPOnly cookie)" },
      ],
    },
    {
      title: "Platform Health",
      icon: "🩺",
      items: [
        { label: "API /api/health", value: status(health?.ok ? "OK" : "Unhealthy") },
        { label: "Database", value: status(health?.database?.connected ? `Connected (${health?.database?.engine || "database"})` : "Database unreachable") },
      ],
    },
    {
      title: "Payment Gateway Configuration",
      icon: "💳",
      items: [
        { label: "Razorpay Configuration", value: status(health?.configured ? "Saved configuration reported" : "No configuration reported") },
        { label: "Gateway Mode", value: status(health?.mode ? health.mode.toUpperCase() : "Not reported") },
        { label: "Live Payments", value: status(health?.livePaymentsEnabled ? "Enabled" : "Disabled (config/status only)") },
        { label: "Webhook Secret", value: status(health?.webhookConfigured ? "Fingerprint reported; no webhook processing in this build" : "Not reported (no webhook processing in this build)") },
      ],
    },
  ];

  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <div>
          <h1>Platform Settings</h1>
        </div>
      </div>

      {(healthError || identityError) && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: 16 }}>
          <span>
            {healthError
              ? `Gateway and platform status could not be loaded: ${healthError}. `
              : `Signed-in user details could not be loaded: ${identityError}. `}
          </span>
          <button type="button" className="admin-btn admin-btn--secondary" onClick={load}>{retryLabel}</button>
        </div>
      )}

      <div className="admin-settings-grid">
        {sections.map((section) => (
          <div key={section.title} className="admin-card">
            <div className="admin-card__header">
              <h3>{section.icon} {section.title}</h3>
            </div>
            <div className="admin-settings-list">
              {section.items.map((item) => (
                <div key={item.label} className="admin-setting-row">
                  <label>{item.label}</label>
                  <span style={{ fontWeight: 600, color: "#111827", fontSize: 13 }}>{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
