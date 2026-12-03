import { useState, useEffect } from "react";
import {
  BarsIcon,
  BoltCircleIcon,
  BookIcon,
  BroomIcon,
  BuildingIcon,
  CateringIcon,
  CloudIcon,
  ShieldSmallIcon,
  SoftwareIcon,
  WalletIcon,
  WaterIcon,
  WifiFilledIcon,
  WrenchIcon,
} from "../../../../components/Icons";
import {
  fetchOrgServices,
  saveOrgServices,
  type OrgServiceItem,
} from "../../../../lib/orgadmin";

const SERVICES_META: Record<string, JSX.Element> = {
  pay_bills: <BoltCircleIcon size={28} />,
  track_expenses: <BarsIcon size={28} />,
  view_history: <BookIcon size={28} />,
  salary_details: <WalletIcon size={28} />,
  software_subs: <SoftwareIcon size={28} />,
  office_rent: <BuildingIcon size={28} />,
  electricity: <BoltCircleIcon size={28} />,
  internet_wifi: <WifiFilledIcon size={28} />,
  drinking_water: <WaterIcon size={28} />,
  housekeeping: <BroomIcon size={28} />,
  catering: <CateringIcon size={28} />,
  office_maint: <WrenchIcon size={28} />,
  security_svcs: <ShieldSmallIcon size={28} />,
  cloud_azure: <CloudIcon size={28} />,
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
      const sorted = found
        .filter((s) => orderKeys.includes(s.service_key))
        .sort((a, b) => orderKeys.indexOf(a.service_key) - orderKeys.indexOf(b.service_key));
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
          const iconEl = SERVICES_META[svc.service_key] || <BoltCircleIcon size={28} />;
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
              {/* Finance-matched Service Icon */}
              <div
                style={{
                  width: "44px",
                  height: "44px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: "10px",
                  flexShrink: 0,
                }}
              >
                {iconEl}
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
