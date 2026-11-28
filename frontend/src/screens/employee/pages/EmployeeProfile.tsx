import React, { useState, useEffect } from "react";
import { employeeApi, type EmployeeProfile } from "../../../lib/employee";
import {
  ProfileNavIcon,
  BuildingIcon,
  RefreshIcon,
  CheckIcon,
  WalletIcon,
} from "../../../components/Icons";

interface EmployeeProfileScreenProps {
  initialProfile?: EmployeeProfile | null;
  onProfileUpdated?: (profile: EmployeeProfile) => void;
}

function formatINR(paise: number): string {
  const rupees = Number(paise ?? 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(rupees);
}

export default function EmployeeProfileScreen({
  initialProfile,
  onProfileUpdated,
}: EmployeeProfileScreenProps) {
  const [profile, setProfile] = useState<EmployeeProfile | null>(
    initialProfile ?? null
  );
  const [loading, setLoading] = useState<boolean>(!initialProfile);
  const [loadError, setLoadError] = useState(false);
  const [phone, setPhone] = useState<string>(initialProfile?.phone || "");
  const [address, setAddress] = useState<string>(initialProfile?.address || "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (initialProfile) {
      setProfile(initialProfile);
      setPhone(initialProfile.phone || "");
      setAddress(initialProfile.address || "");
    }
    void loadProfile();
  }, []);

  const loadProfile = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await employeeApi.getProfile();
      if (res?.profile) {
        setProfile(res.profile);
        setPhone(res.profile.phone || "");
        setAddress(res.profile.address || "");
        onProfileUpdated?.(res.profile);
      } else {
        // A missing profile is an error, not a licence to invent an identity.
        setLoadError(true);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await employeeApi.updateProfile({ phone, address });
      if (res?.profile) {
        setProfile(res.profile);
        setPhone(res.profile.phone || "");
        setAddress(res.profile.address || "");
        onProfileUpdated?.(res.profile);
        setMessage({ type: "success", text: "Personal contact details updated successfully." });
      } else {
        setMessage({ type: "error", text: "Profile update failed. No changes were saved." });
      }
    } catch {
      setMessage({ type: "error", text: "Could not save contact details. Please retry." });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (profile) {
      setPhone(profile.phone || "");
      setAddress(profile.address || "");
      setMessage(null);
    }
  };

  // If loading and no profile exists yet, show styled skeleton instead of plain hanging text
  if (loading && !profile) {
    return (
      <div style={{ maxWidth: "1000px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "20px" }}>
        <div className="admin-overview__header">
          <div>
            <h1>Employee Profile & Identity</h1>
          </div>
        </div>
        <div
          className="admin-card"
          style={{
            padding: "50px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "14px",
          }}
        >
          <div
            style={{
              width: "40px",
              height: "40px",
              border: "3px solid #e2e8f0",
              borderTopColor: "#5e3a8c",
              borderRadius: "50%",
              animation: "spin 0.8s linear infinite",
            }}
          />
          <span style={{ color: "var(--ink-soft, #5b5a7a)", fontSize: "14px", fontWeight: 500 }}>
            Loading employee credentials...
          </span>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div style={{ maxWidth: "1000px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "20px" }}>
        <div className="admin-overview__header">
          <div>
            <h1>Employee Profile & Identity</h1>
          </div>
        </div>
        <div
          role="alert"
          style={{
            padding: "48px 24px",
            textAlign: "center",
            color: "#991b1b",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: 12,
            fontSize: 14,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Profile unavailable</div>
          <div style={{ marginBottom: 16, color: "#7f1d1d", fontSize: 13 }}>
            Employee identity and allowance details could not be loaded. No placeholder data is shown.
          </div>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={() => void loadProfile()}
            disabled={loading}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const activeProfile = profile;
  const initialLetter = (activeProfile.name || "?").charAt(0).toUpperCase();

  return (
    <div style={{ maxWidth: "1000px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header section matching Super Admin style */}
      <div className="admin-overview__header" style={{ marginBottom: "0px" }}>
        <div>
          <h1>Employee Profile & Identity</h1>
        </div>
        <button
          onClick={loadProfile}
          className="admin-btn admin-btn--secondary"
          style={{ display: "flex", alignItems: "center", gap: "6px" }}
          disabled={loading}
          title="Refresh Profile"
        >
          <RefreshIcon size={14} className={loading ? "spin" : ""} />
          <span>{loading ? "Refreshing..." : "Refresh"}</span>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          style={{
            padding: "12px 16px",
            borderRadius: 10,
            border: "1px solid #fecaca",
            background: "#fef2f2",
            color: "#991b1b",
            fontSize: 13,
          }}
        >
          Could not refresh the profile. Showing the last loaded details.{" "}
          <button
            type="button"
            onClick={() => void loadProfile()}
            disabled={loading}
            style={{ background: "none", border: "none", color: "inherit", textDecoration: "underline", cursor: "pointer" }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Profile Hero Header Card */}
      <div
        className="admin-card"
        style={{
          padding: "28px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "24px",
          background: "linear-gradient(135deg, #452267 0%, #51449d 100%)",
          color: "#ffffff",
          borderRadius: "18px",
          boxShadow: "0 12px 32px rgba(69, 34, 103, 0.22)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
          {/* Avatar with Status Badge */}
          <div style={{ position: "relative" }}>
            <div
              style={{
                width: "72px",
                height: "72px",
                borderRadius: "50%",
                background: "linear-gradient(135deg, #7c3aed 0%, #3b82f6 100%)",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "28px",
                fontWeight: 800,
                border: "3px solid rgba(255, 255, 255, 0.3)",
                boxShadow: "0 4px 16px rgba(0, 0, 0, 0.25)",
                flexShrink: 0,
              }}
            >
              {initialLetter}
            </div>
            <span
              style={{
                position: "absolute",
                bottom: "2px",
                right: "2px",
                width: "16px",
                height: "16px",
                backgroundColor: "#10b981",
                border: "2.5px solid #452267",
                borderRadius: "50%",
              }}
              title="Account Active"
            />
          </div>

          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: "24px", fontWeight: 700, color: "#ffffff", letterSpacing: "-0.01em" }}>
                {activeProfile.name}
              </h2>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  padding: "3px 10px",
                  borderRadius: "20px",
                  backgroundColor: "rgba(16, 185, 129, 0.22)",
                  color: "#6ee7b7",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                }}
              >
                <CheckIcon size={12} />
                {activeProfile.status || "Unknown"}
              </span>
            </div>

            <div style={{ fontSize: "14px", color: "rgba(255, 255, 255, 0.9)", marginTop: "6px" }}>
              <strong>{activeProfile.designation || "Unavailable"}</strong> &bull;{" "}
              {activeProfile.department_name || "Unavailable"}
            </div>

            <div style={{ fontSize: "12.5px", color: "rgba(255, 255, 255, 0.72)", marginTop: "4px" }}>
              Employee ID: <strong style={{ color: "#ffffff" }}>{activeProfile.employee_id}</strong> &bull;{" "}
              Organization: <strong style={{ color: "#ffffff" }}>{activeProfile.company_name || "Unavailable"}</strong>
            </div>
          </div>
        </div>

        {/* Corporate Allowance Card */}
        <div
          style={{
            background: "rgba(255, 255, 255, 0.12)",
            backdropFilter: "blur(8px)",
            padding: "14px 20px",
            borderRadius: "14px",
            border: "1px solid rgba(255, 255, 255, 0.18)",
            display: "flex",
            alignItems: "center",
            gap: "14px",
          }}
        >
          <div
            style={{
              width: "42px",
              height: "42px",
              borderRadius: "10px",
              background: "rgba(255, 255, 255, 0.2)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
            }}
          >
            <WalletIcon size={22} />
          </div>
          <div>
            <div style={{ fontSize: "11.5px", textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255, 255, 255, 0.75)", fontWeight: 600 }}>
              Corporate Allowance
            </div>
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#ffffff" }}>
              {activeProfile.corporate_allowance_paise == null
                ? "Unavailable"
                : formatINR(activeProfile.corporate_allowance_paise)}
            </div>
          </div>
        </div>
      </div>

      {/* Feedback Message */}
      {message && (
        <div
          style={{
            padding: "14px 18px",
            borderRadius: "12px",
            background: message.type === "success" ? "#f0fdf4" : "#fef2f2",
            border: `1px solid ${message.type === "success" ? "#bbf7d0" : "#fecdd3"}`,
            color: message.type === "success" ? "#166534" : "#991b1b",
            fontSize: "13.5px",
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <CheckIcon size={16} />
          <span>{message.text}</span>
        </div>
      )}

      {/* Main Content Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "24px" }}>
        {/* Card 1: Official Corporate Employment Details (Read-Only) */}
        <div className="admin-card" style={{ padding: "26px" }}>
          <div className="admin-card__header" style={{ marginBottom: "20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "10px",
                  backgroundColor: "#f5f3ff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#7c3aed",
                }}
              >
                <BuildingIcon size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                  Corporate Employment Details
                </h3>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "13.5px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Official Corporate Email</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>{activeProfile.email || "Unavailable"}</span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Employee Serial ID</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b", fontFamily: "monospace", fontSize: "13px" }}>
                {activeProfile.employee_id || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Organization / Client</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.company_name || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Assigned Department</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.department_name || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Official Designation</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.designation || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Reporting Manager</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.reporting_manager || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Employment Type</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.employment_type || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>Date of Joining</span>
              <span style={{ fontWeight: 600, color: "#1e1b4b" }}>
                {activeProfile.joining_date || "Unavailable"}
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0" }}>
              <span style={{ color: "var(--ink-soft, #5b5a7a)" }}>HR Verification Status</span>
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "3px 10px",
                  borderRadius: "12px",
                  background: activeProfile.status === "active" ? "#ecfdf5" : "#fee2e2",
                  color: activeProfile.status === "active" ? "#059669" : "#dc2626",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                {activeProfile.status || "Unknown"}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Editable Personal Contact Details */}
        <div className="admin-card" style={{ padding: "26px" }}>
          <div className="admin-card__header" style={{ marginBottom: "20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "10px",
                  backgroundColor: "#eff6ff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#2563eb",
                }}
              >
                <ProfileNavIcon size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                  Personal Contact Information
                </h3>
              </div>
            </div>
          </div>

          <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            <div>
              <label
                style={{
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#1e1b4b",
                  display: "block",
                  marginBottom: "6px",
                }}
              >
                Mobile Phone Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter mobile number"
                style={{
                  width: "100%",
                  padding: "11px 14px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  fontSize: "14px",
                  boxSizing: "border-box",
                  outline: "none",
                  transition: "border-color 0.15s, box-shadow 0.15s",
                }}
                onFocus={(e) => (e.target.style.borderColor = "#7c3aed")}
                onBlur={(e) => (e.target.style.borderColor = "#cbd5e1")}
              />
            </div>

            <div>
              <label
                style={{
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#1e1b4b",
                  display: "block",
                  marginBottom: "6px",
                }}
              >
                Residential / Work Address
              </label>
              <textarea
                rows={4}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Enter complete residential or office location address..."
                style={{
                  width: "100%",
                  padding: "11px 14px",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  fontSize: "14px",
                  boxSizing: "border-box",
                  fontFamily: "inherit",
                  outline: "none",
                  lineHeight: 1.5,
                  transition: "border-color 0.15s, box-shadow 0.15s",
                }}
                onFocus={(e) => (e.target.style.borderColor = "#7c3aed")}
                onBlur={(e) => (e.target.style.borderColor = "#cbd5e1")}
              />
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
              <button
                type="submit"
                disabled={saving}
                className="admin-btn admin-btn--primary"
                style={{ flex: 1, padding: "12px 18px", fontSize: "14px", fontWeight: 600 }}
              >
                {saving ? "Saving Changes..." : "Save Contact Info"}
              </button>
              <button
                type="button"
                onClick={handleReset}
                disabled={saving}
                className="admin-btn admin-btn--secondary"
                style={{ padding: "12px 18px", fontSize: "14px" }}
              >
                Reset
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
