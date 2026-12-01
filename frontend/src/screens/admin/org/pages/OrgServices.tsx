import { useState, useEffect } from "react";
import {
  fetchOrgServices,
  saveOrgServices,
  type OrgServiceItem,
} from "../../../../lib/orgadmin";

// Built-in styling and icons matched to the screenshot
interface ServiceMeta {
  bgColor: string;
  iconColor: string;
  icon: JSX.Element;
}

const SERVICES_META: Record<string, ServiceMeta> = {
  software_subs: {
    bgColor: "#e0f2fe",
    iconColor: "#0284c7",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
        <line x1="2" y1="20" x2="22" y2="20" />
      </svg>
    ),
  },
  office_rent: {
    bgColor: "#dcfce7",
    iconColor: "#16a34a",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <path d="M9 22v-4h6v4M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01" />
      </svg>
    ),
  },
  electricity: {
    bgColor: "#fef3c7",
    iconColor: "#d97706",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
  },
  internet_wifi: {
    bgColor: "#e0f2fe",
    iconColor: "#2563eb",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />
      </svg>
    ),
  },
  drinking_water: {
    bgColor: "#e0f2fe",
    iconColor: "#0284c7",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
      </svg>
    ),
  },
  housekeeping: {
    bgColor: "#e0e7ff",
    iconColor: "#4f46e5",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m19 11-4-4M13.5 8.5l-8 8A2 2 0 0 0 5 18v2h2a2 2 0 0 0 1.5-.5l8-8M17 3l4 4" />
        <path d="M3 21h4" />
      </svg>
    ),
  },
  catering: {
    bgColor: "#f3e8ff",
    iconColor: "#9333ea",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9333ea" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 17H6a2 2 0 0 1-2-2 8 8 0 0 1 16 0 2 2 0 0 1-2 2zM12 7V4M10 4h4M4 20h16" />
      </svg>
    ),
  },
  office_maint: {
    bgColor: "#e0f2fe",
    iconColor: "#2563eb",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
  },
  salary: {
    bgColor: "#e0f2fe",
    iconColor: "#2563eb",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  cloud_azure: {
    bgColor: "#e0f2fe",
    iconColor: "#0284c7",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
      </svg>
    ),
  },
  corporate_budget: {
    bgColor: "#dcfce7",
    iconColor: "#16a34a",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <line x1="10" y1="9" x2="8" y2="9" />
      </svg>
    ),
  },
  pay_bills: {
    bgColor: "#fef3c7",
    iconColor: "#d97706",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
      </svg>
    ),
  },
  track_expenses: {
    bgColor: "#d1fae5",
    iconColor: "#059669",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
        <polyline points="17 6 23 6 23 12" />
      </svg>
    ),
  },
  view_history: {
    bgColor: "#f1f5f9",
    iconColor: "#475569",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
  },
  security_svcs: {
    bgColor: "#fee2e2",
    iconColor: "#dc2626",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
  },
  reports: {
    bgColor: "#e0e7ff",
    iconColor: "#4f46e5",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
  },
  utilities: {
    bgColor: "#fef3c7",
    iconColor: "#d97706",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
    ),
  },
  salary_details: {
    bgColor: "#ecfdf5",
    iconColor: "#059669",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      </svg>
    ),
  },
};

export default function OrgServices() {
  const [services, setServices] = useState<OrgServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadServices = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchOrgServices();
      const found = Array.isArray(res.services) ? res.services : [];
      const orderKeys = Object.keys(SERVICES_META);
      const sorted = [...found].sort((a, b) => {
        const idxA = orderKeys.indexOf(a.service_key);
        const idxB = orderKeys.indexOf(b.service_key);
        return (idxA >= 0 ? idxA : 999) - (idxB >= 0 ? idxB : 999);
      });
      setServices(sorted);
    } catch (e) {
      // No silent hard-coded defaults: make the failure explicit and retryable.
      setServices([]);
      setLoadError((e as Error).message || "Services could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadServices();
  }, []);

  const persist = async (updated: OrgServiceItem[], payload: { service_key: string; enabled: boolean }[]) => {
    setServices(updated);
    setSaveError(null);
    setSaveStatus("saving");
    try {
      await saveOrgServices(payload);
      window.dispatchEvent(new CustomEvent("eruppee:services-updated", { detail: updated }));
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch (e) {
      // Roll back the optimistic change so the UI never claims a save that failed.
      setServices(services);
      setSaveError((e as Error).message || "Changes could not be saved.");
      setSaveStatus("idle");
    }
  };

  const handleToggle = async (key: string) => {
    const updated = services.map((s) => {
      if (s.service_key === key) {
        return { ...s, enabled: s.enabled === 1 ? 0 : 1 };
      }
      return s;
    });
    const target = updated.find((s) => s.service_key === key);
    await persist(updated, [{ service_key: key, enabled: Boolean(target?.enabled) }]);
  };

  const handleEnableAll = async () => {
    const updated = services.map((s) => ({ ...s, enabled: 1 }));
    await persist(updated, updated.map((s) => ({ service_key: s.service_key, enabled: true })));
  };

  const handleDisableAll = async () => {
    const updated = services.map((s) => ({ ...s, enabled: 0 }));
    await persist(updated, updated.map((s) => ({ service_key: s.service_key, enabled: false })));
  };

  return (
    <div className="org-services" style={{ maxWidth: 1200, margin: "0 auto", paddingBottom: "2rem" }}>
      {/* Header */}
      <div
        className="admin-overview__header"
        style={{
          marginBottom: "1.75rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#1e293b", margin: 0 }}>
            Enterprise Services & Modules
          </h1>
          <p style={{ color: "#64748b", margin: "0.35rem 0 0", fontSize: "0.9rem" }}>
            Enable or restrict operational services, automated bill payments, cloud infrastructure, and expense vouchers for your organization.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          {saveStatus === "saving" && (
            <span style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>Saving changes…</span>
          )}
          {saveStatus === "saved" && (
            <span
              style={{
                fontSize: "0.8rem",
                color: "#16a34a",
                fontWeight: 700,
                background: "#dcfce7",
                padding: "3px 10px",
                borderRadius: 12,
              }}
            >
              ✓ Saved
            </span>
          )}
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={handleEnableAll}
            disabled={loading || !!loadError || services.length === 0 || saveStatus === "saving"}
            style={{ fontSize: "0.82rem", padding: "5px 12px" }}
          >
            Enable All
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={handleDisableAll}
            disabled={loading || !!loadError || services.length === 0 || saveStatus === "saving"}
            style={{ fontSize: "0.82rem", padding: "5px 12px" }}
          >
            Disable All
          </button>
        </div>
      </div>

      {loadError && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: 16 }}>
          <span>Services could not be loaded: {loadError}. No sample services are shown in their place. </span>
          <button type="button" className="admin-btn admin-btn--secondary" onClick={() => void loadServices()}>Retry</button>
        </div>
      )}
      {saveError && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: 16 }}>{saveError}</div>
      )}
      {loading && <div className="admin-loading">Loading organization services…</div>}
      {!loading && !loadError && services.length === 0 && (
        <div className="callout" role="status">No services are configured for this organization.</div>
      )}

      {/* Grid of Rounded Cards from the API (only after a successful load) */}
      {!loading && !loadError && services.length > 0 && (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
          gap: "18px",
        }}
      >
        {services.map((svc) => {
          const meta = SERVICES_META[svc.service_key] || {
            bgColor: "#eff6ff",
            iconColor: "#2563eb",
            icon: (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
              </svg>
            ),
          };
          const isEnabled = svc.enabled === 1;

          return (
            <div
              key={svc.service_key}
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "14px",
                border: "1px solid #eef2f6",
                boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)",
                padding: "24px 16px 20px 16px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "space-between",
                minHeight: "155px",
                transition: "all 0.18s ease",
                cursor: "pointer",
                userSelect: "none",
              }}
              onClick={() => handleToggle(svc.service_key)}
            >
              {/* Circular Icon Container */}
              <div
                style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  backgroundColor: meta.bgColor,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: "12px",
                  flexShrink: 0,
                }}
              >
                {meta.icon}
              </div>

              {/* Service Label */}
              <div
                style={{
                  fontSize: "13.5px",
                  fontWeight: 600,
                  color: "#1e293b",
                  textAlign: "center",
                  marginBottom: "16px",
                  lineHeight: "1.3",
                  minHeight: "36px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {svc.service_name}
              </div>

              {/* Clean Modern Toggle Switch */}
              <div
                role="switch"
                aria-checked={isEnabled}
                tabIndex={0}
                style={{
                  width: "46px",
                  height: "25px",
                  borderRadius: "13px",
                  backgroundColor: isEnabled ? "#2563eb" : "#cbd5e1",
                  position: "relative",
                  transition: "background-color 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggle(svc.service_key);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleToggle(svc.service_key);
                  }
                }}
              >
                <div
                  style={{
                    width: "19px",
                    height: "19px",
                    borderRadius: "50%",
                    backgroundColor: "#ffffff",
                    position: "absolute",
                    top: "3px",
                    left: isEnabled ? "24px" : "3px",
                    transition: "left 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.25)",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
