import { useState, useEffect, type FormEvent } from "react";
import {
  validateIdentifiers,
  onboardOrganization,
  fetchSubscriptionPlans,
  type SubscriptionPlanRecord,
} from "../../../lib/superadmin";

interface AdminOnboardingProps {
  onSuccess: (orgId: string) => void;
}

export default function AdminOnboarding({ onSuccess }: AdminOnboardingProps) {
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);

  // Form State
  const [companyName, setCompanyName] = useState("");
  const [cin, setCin] = useState("");
  const [gstin, setGstin] = useState("");
  const [companyType, setCompanyType] = useState("Private Limited");
  const [industry, setIndustry] = useState("Information Technology");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pinCode, setPinCode] = useState("");
  const [country, setCountry] = useState("India");

  // Organization Admin Account
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPhone, setAdminPhone] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [autoGeneratePassword, setAutoGeneratePassword] = useState(true);

  // Subscription Details
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [durationMonths, setDurationMonths] = useState(1);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Validation & Submission State
  const [cinValidation, setCinValidation] = useState<{ valid?: boolean; error?: string }>({});
  const [gstValidation, setGstValidation] = useState<{ valid?: boolean; error?: string }>({});
  const [validating, setValidating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    orgName: string;
    orgId: string;
    adminEmail: string;
    tempPassword?: string;
  } | null>(null);

  useEffect(() => {
    fetchSubscriptionPlans()
      .then((res) => {
        setPlans(res.plans);
        if (res.plans.length > 0) setSelectedPlanId(res.plans[0].id);
      })
      .catch(() => {})
      .finally(() => setLoadingPlans(false));
  }, []);

  // Compute expiry date safely
  const parsedStart = new Date(startDate);
  const expiryDate = Number.isNaN(parsedStart.getTime())
    ? ""
    : new Date(parsedStart.getTime() + durationMonths * 30 * 86400000)
        .toISOString()
        .slice(0, 10);

  const handleValidateIdentifiers = async () => {
    if (!cin.trim() && !gstin.trim()) return;
    setValidating(true);
    try {
      const res = await validateIdentifiers(cin.trim(), gstin.trim());
      setCinValidation(res?.cin ?? {});
      setGstValidation(res?.gstin ?? {});
    } catch {
      // Ignore network errors
    } finally {
      setValidating(false);
    }
  };

  const handleSubmit = async (e: FormEvent, isDraft = false) => {
    e.preventDefault();
    setFormError(null);

    if (!isDraft) {
      if (!companyName.trim()) return setFormError("Company name is required.");
      if (!cin.trim()) return setFormError("Corporate Identification Number (CIN) is required.");
      if (!gstin.trim()) return setFormError("GST Number (GSTIN) is required.");
      if (!adminEmail.trim()) return setFormError("Organization Admin email is required.");
      if (!autoGeneratePassword && adminPassword.length < 10) {
        return setFormError("Admin initial password must be at least 10 characters.");
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        name: companyName.trim(),
        cin: cin.trim().toUpperCase(),
        gstin: gstin.trim().toUpperCase(),
        company_type: companyType,
        industry,
        address: address.trim(),
        city: city.trim(),
        state: state.trim(),
        pin_code: pinCode.trim(),
        country,
        admin_name: adminName.trim(),
        admin_email: adminEmail.trim(),
        admin_phone: adminPhone.trim(),
        initialPassword: autoGeneratePassword ? undefined : adminPassword,
        subscriptionPlanId: selectedPlanId,
        billingCycle,
        durationMonths,
        startDate,
        isDraft,
      };

      const res = await onboardOrganization(payload);
      setSuccessInfo({
        orgName: res.organization.name,
        orgId: res.organization.id,
        adminEmail: adminEmail.trim(),
        tempPassword: res.tempPassword,
      });
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (successInfo) {
    return (
      <div className="admin-onboarding-success">
        <div className="admin-card" style={{ maxWidth: 650, margin: "2rem auto", padding: "2.5rem", textAlign: "center" }}>
          <div style={{ fontSize: "3.5rem", marginBottom: "1rem" }}>🎉</div>
          <h2 style={{ fontSize: "1.75rem", color: "#1e293b", marginBottom: "0.5rem" }}>
            Organization Successfully Onboarded!
          </h2>
          <p style={{ color: "#64748b", marginBottom: "2rem" }}>
            <strong>{successInfo.orgName}</strong> is now registered in Rupee Vault.
          </p>

          <div style={{ background: "#f8fafc", padding: "1.5rem", borderRadius: 12, border: "1px solid #e2e8f0", textAlign: "left", marginBottom: "2rem" }}>
            <p style={{ margin: "0 0 0.5rem 0" }}><strong>Organization ID:</strong> <code>{successInfo.orgId}</code></p>
            <p style={{ margin: "0 0 0.5rem 0" }}><strong>Admin Email:</strong> <code>{successInfo.adminEmail}</code></p>
            {successInfo.tempPassword && (
              <p style={{ margin: "0.5rem 0 0 0", color: "#b45309" }}>
                <strong>Initial Temporary Password:</strong>{" "}
                <code style={{ background: "#fef3c7", padding: "0.2rem 0.5rem", borderRadius: 4, fontWeight: "bold" }}>
                  {successInfo.tempPassword}
                </code>
                <br />
                <small style={{ color: "#64748b" }}>Please share this securely with the organization administrator.</small>
              </p>
            )}
          </div>

          <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={() => onSuccess(successInfo.orgId)}
            >
              View In Organizations
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              onClick={() => {
                setSuccessInfo(null);
                setCompanyName("");
                setCin("");
                setGstin("");
                setAdminEmail("");
                setAddress("");
              }}
            >
              Onboard Another Organization
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-onboarding">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Company Onboarding</h1>
        </div>
      </div>

      {formError && (
        <div className="callout callout--warn" style={{ marginBottom: "1.5rem" }}>
          <strong>Error:</strong> {formError}
        </div>
      )}

      <form onSubmit={(e) => handleSubmit(e, false)} className="admin-form-shell">
        {/* Section 1: Company Information */}
        <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
          <div className="admin-card__header">
            <h3>1. Company Information</h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>Official Corporate Credentials</span>
          </div>

          <div className="admin-form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1rem" }}>
            <div className="admin-field">
              <label>Company Legal Name *</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. Acme Technologies Private Limited"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
              />
            </div>

            <div className="admin-field">
              <label>Company Type</label>
              <select
                className="admin-input"
                value={companyType}
                onChange={(e) => setCompanyType(e.target.value)}
              >
                <option value="Private Limited">Private Limited (Pvt Ltd)</option>
                <option value="Public Limited">Public Limited (Ltd)</option>
                <option value="LLP">Limited Liability Partnership (LLP)</option>
                <option value="Sole Proprietorship">Sole Proprietorship</option>
                <option value="Partnership">Partnership</option>
              </select>
            </div>

            <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
              <label>
                Corporate Identification Number (CIN) *
                {cinValidation.valid && <span style={{ color: "#10b981", marginLeft: 8 }}>✓ Format Valid</span>}
                {cinValidation.error && <span style={{ color: "#ef4444", marginLeft: 8 }}>✗ {cinValidation.error}</span>}
              </label>
              <input
                type="text"
                className="admin-input"
                placeholder="21-digit CIN (e.g. U72200TG2020PTC123456)"
                value={cin}
                onChange={(e) => {
                  setCin(e.target.value.toUpperCase());
                  setCinValidation({});
                }}
                onBlur={handleValidateIdentifiers}
                maxLength={21}
                required
              />
              <small style={{ color: "#64748b", fontSize: "0.75rem" }}>Format-validated Indian CIN</small>
            </div>

            <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
              <label>
                GST Identification Number (GSTIN) *
                {gstValidation.valid && <span style={{ color: "#10b981", marginLeft: 8 }}>✓ Format Valid</span>}
                {gstValidation.error && <span style={{ color: "#ef4444", marginLeft: 8 }}>✗ {gstValidation.error}</span>}
              </label>
              <input
                type="text"
                className="admin-input"
                placeholder="15-digit GSTIN (e.g. 29ABCDE1234F1Z5)"
                value={gstin}
                onChange={(e) => {
                  setGstin(e.target.value.toUpperCase());
                  setGstValidation({});
                }}
                onBlur={handleValidateIdentifiers}
                maxLength={15}
                required
              />
              <small style={{ color: "#64748b", fontSize: "0.75rem" }}>Format-validated Indian GSTIN</small>
            </div>

            <div className="admin-field">
              <label>Industry</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. Financial Services, SaaS, Healthcare"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label>Country</label>
              <input
                type="text"
                className="admin-input"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </div>
          </div>

          <div className="admin-field" style={{ marginTop: "1rem" }}>
            <label>Registered Corporate Address</label>
            <input
              type="text"
              className="admin-input"
              placeholder="Building, Street, Landmark"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem", marginTop: "1rem" }}>
            <div className="admin-field">
              <label>City</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. Hyderabad"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>State</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. Telangana"
                value={state}
                onChange={(e) => setState(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>PIN Code</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. 500081"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                maxLength={6}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Organization Admin Account */}
        <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
          <div className="admin-card__header">
            <h3>2. Organization Administrator Account</h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>Primary Platform Manager</span>
          </div>

          <div className="admin-form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1rem" }}>
            <div className="admin-field">
              <label>Admin Full Name</label>
              <input
                type="text"
                className="admin-input"
                placeholder="e.g. Sunita Sharma"
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Admin Email ID *</label>
              <input
                type="email"
                className="admin-input"
                placeholder="admin@acme.com"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label>Contact Phone</label>
              <input
                type="tel"
                className="admin-input"
                placeholder="e.g. 9123456789"
                value={adminPhone}
                onChange={(e) => setAdminPhone(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Initial Password Setup</label>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.5rem" }}>
                <input
                  type="checkbox"
                  id="auto-gen"
                  checked={autoGeneratePassword}
                  onChange={(e) => setAutoGeneratePassword(e.target.checked)}
                />
                <label htmlFor="auto-gen" style={{ cursor: "pointer", fontSize: "0.9rem" }}>
                  Generate secure temporary password automatically
                </label>
              </div>
              {!autoGeneratePassword && (
                <input
                  type="password"
                  className="admin-input"
                  style={{ marginTop: "0.5rem" }}
                  placeholder="Enter manual temporary password (min 10 chars)"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  minLength={10}
                />
              )}
            </div>
          </div>
        </div>

        {/* Section 3: Subscription Plan & Provisioning */}
        <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
          <div className="admin-card__header">
            <h3>3. Subscription Plan & Billing</h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>Platform Access Tier</span>
          </div>

          {loadingPlans ? (
            <p>Loading subscription plans…</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem" }}>
              <div className="admin-field">
                <label>Select Plan *</label>
                <select
                  className="admin-input"
                  value={selectedPlanId}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.monthly_price_paise === 0 ? "Free Trial" : `₹${p.monthly_price_paise / 100}/mo`})
                    </option>
                  ))}
                </select>
              </div>

              <div className="admin-field">
                <label>Billing Cycle</label>
                <select
                  className="admin-input"
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as "monthly" | "annual")}
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                </select>
              </div>

              <div className="admin-field">
                <label>Duration (Months)</label>
                <input
                  type="number"
                  className="admin-input"
                  min={1}
                  max={36}
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(Math.max(1, Number(e.target.value)))}
                />
              </div>

              <div className="admin-field">
                <label>Start Date</label>
                <input
                  type="date"
                  className="admin-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>

              <div className="admin-field">
                <label>Calculated Expiry Date</label>
                <input
                  type="date"
                  className="admin-input"
                  value={expiryDate}
                  disabled
                  style={{ background: "#f1f5f9" }}
                />
              </div>

              <div className="admin-field">
                <label>Initial Status</label>
                <input
                  type="text"
                  className="admin-input"
                  value="Active / Approved"
                  disabled
                  style={{ background: "#f1f5f9" }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "1rem", marginTop: "2rem" }}>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={(e) => handleSubmit(e, true)}
            disabled={submitting}
          >
            Save as Draft
          </button>
          <button
            type="submit"
            className="admin-btn admin-btn--primary"
            disabled={submitting || validating}
          >
            {submitting ? "Provisioning Organization…" : "Complete Onboarding & Activate"}
          </button>
        </div>
      </form>
    </div>
  );
}
