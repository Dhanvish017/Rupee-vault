import { useState, useEffect, type FormEvent } from "react";
import {
  fetchOrgVendors,
  fetchOrgWorkspaceUsers,
  createOrgVendor,
  createVendorAccount,
  setVendorAccess,
  type OrgVendor,
  type OrgMerchant,
  type OrgWorkspaceUser,
} from "../../../../lib/orgadmin";

type VendorRow = {
  key: string;
  id: string;
  vendor_code: string;
  name: string;
  email: string;
  phone?: string;
  category: string;
  upi_id?: string;
  address?: string;
  status: string;
  statusLabel: string;
  created_at?: string | null;
  source: "directory" | "account";
  account_id?: number;
  login_active?: boolean;
  directory?: OrgVendor;
  merchant?: OrgMerchant;
};

const CATEGORY_OPTIONS = ["Cab", "Hotel", "Airline", "Restaurant"] as const;
const CUSTOM_CATEGORY_VALUE = "__custom__";

const EMPTY_FORM = {
  name: "",
  email: "",
  phone: "",
  merchant_code: "",
  password: "",
  categorySelect: "Cab",
  customCategory: "",
  upi_id: "",
  address: "",
};

export default function OrgVendors() {
  const [vendors, setVendors] = useState<OrgVendor[]>([]);
  const [merchants, setMerchants] = useState<OrgMerchant[]>([]);
  const [accounts, setAccounts] = useState<OrgWorkspaceUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");
  const [selectedVendor, setSelectedVendor] = useState<VendorRow | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setLoadError(null);
    const [directory, workspace] = await Promise.allSettled([
      fetchOrgVendors(),
      fetchOrgWorkspaceUsers(),
    ]);
    if (directory.status === "fulfilled") {
      setVendors(directory.value.vendors || []);
      setMerchants(directory.value.merchants || []);
    }
    if (workspace.status === "fulfilled") {
      setAccounts((workspace.value.users || []).filter((user) => user.role === "vendor"));
    }
    const failed: string[] = [];
    if (directory.status === "rejected") failed.push("vendor directory");
    if (workspace.status === "rejected") failed.push("vendor accounts");
    if (failed.length) setLoadError(`Could not load ${failed.join(" and ")}.`);
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const resolvedCategory =
    form.categorySelect === CUSTOM_CATEGORY_VALUE
      ? form.customCategory.trim()
      : form.categorySelect;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);

    if (!form.name.trim()) {
      setErrorMsg("Vendor name is required.");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
      setErrorMsg("A valid vendor email is required.");
      return;
    }
    if (!form.phone.trim()) {
      setErrorMsg("Phone number is required.");
      return;
    }
    if (!form.merchant_code.trim()) {
      setErrorMsg("Merchant code is required.");
      return;
    }
    if (form.password.length < 12) {
      setErrorMsg("Password must be at least 12 characters.");
      return;
    }
    if (!resolvedCategory) {
      setErrorMsg("Please select or type a category.");
      return;
    }

    setSubmitting(true);
    try {
      const merchantCode = form.merchant_code.trim().toUpperCase();
      const account = await createVendorAccount({
        full_name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        phone: form.phone.trim(),
        merchant_code: merchantCode,
      });

      let directoryMessage = "";
      try {
        const res = await createOrgVendor({
          name: form.name.trim(),
          vendor_code: merchantCode,
          category: resolvedCategory,
          email: form.email.trim(),
          phone: form.phone.trim(),
          upi_id: form.upi_id.trim() || undefined,
          address: form.address.trim() || undefined,
          status: "verified",
          merchant_codes: [
            {
              name: form.name.trim(),
              code: merchantCode,
              category: resolvedCategory,
            },
          ],
        });
        directoryMessage = ` ${res.message}`;
      } catch (err) {
        directoryMessage = ` Directory entry could not be saved: ${(err as Error).message}`;
      }

      setShowAddModal(false);
      setForm({ ...EMPTY_FORM });
      setShowPassword(false);
      setNotice(`Vendor "${form.name.trim()}" (${account.email}) added.${directoryMessage}`);
      await loadData();
    } catch (err) {
      setErrorMsg((err as Error).message || "Could not create vendor.");
    } finally {
      setSubmitting(false);
    }
  };

  const accountForEmail = (email: string) =>
    accounts.find((account) => account.email.toLowerCase() === email.trim().toLowerCase());
  const merchantFor = (accountId?: number, vendorCode?: string) =>
    merchants.find((item) => item.merchant_code === `VEND-${accountId}` || item.merchant_code === vendorCode);

  const directoryRows: VendorRow[] = vendors.map((vendor) => {
    const account = vendor.email ? accountForEmail(vendor.email) : undefined;
    const active = account ? account.status === "Active" : vendor.status === "verified";
    return {
      key: `directory-${vendor.id}`,
      id: vendor.id,
      vendor_code: vendor.vendor_code,
      name: vendor.name,
      email: vendor.email || "",
      phone: vendor.phone,
      category: vendor.category,
      upi_id: vendor.upi_id,
      address: vendor.address,
      status: active ? "verified" : "suspended",
      statusLabel: account ? account.status : vendor.status,
      created_at: vendor.created_at,
      source: "directory" as const,
      account_id: account?.id,
      login_active: account ? account.status === "Active" : undefined,
      directory: vendor,
      merchant: merchantFor(account?.id, vendor.vendor_code),
    };
  });

  const rows: VendorRow[] = [
    ...directoryRows,
    ...accounts
      .filter((account) => !directoryRows.some((row) => row.email.toLowerCase() === account.email.toLowerCase()))
      .map((account) => {
        const merchant = merchantFor(account.id);
        const active = account.status === "Active";
        return {
          key: `account-${account.id}`,
          id: String(account.id),
          vendor_code: merchant?.merchant_code || "—",
          name: account.name,
          email: account.email,
          phone: "",
          category: merchant?.category || "Vendor",
          upi_id: "",
          address: merchant?.address || "",
          status: active ? "verified" : "suspended",
          statusLabel: account.status,
          created_at: account.created_at,
          source: "account" as const,
          account_id: account.id,
          login_active: active,
          merchant,
        };
      }),
  ];

  const isActiveRow = (row: VendorRow) =>
    row.account_id ? row.login_active === true : row.status === "verified";
  const activeCount = rows.filter(isActiveRow).length;
  const disabledCount = rows.length - activeCount;

  const filtered = rows.filter((row) => {
    if (statusFilter === "active" && !isActiveRow(row)) return false;
    if (statusFilter === "disabled" && isActiveRow(row)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.name.toLowerCase().includes(q) ||
      row.vendor_code.toLowerCase().includes(q) ||
      row.email.toLowerCase().includes(q) ||
      row.category.toLowerCase().includes(q) ||
      (row.upi_id && row.upi_id.toLowerCase().includes(q))
    );
  });

  const handleToggleAccess = async (row: VendorRow) => {
    if (row.account_id === undefined) return;
    const activate = !row.login_active;
    if (!confirm(`${activate ? "Activate" : "Disable"} vendor login for ${row.email || row.name}?`)) return;
    setActionError(null);
    setActionBusyId(row.key);
    try {
      await setVendorAccess(row.account_id, activate);
      setSelectedVendor(null);
      setNotice(`Vendor login ${activate ? "activated" : "disabled"} for ${row.email || row.name}.`);
      await loadData();
    } catch (err) {
      setActionError((err as Error).message || "Could not update vendor access.");
    } finally {
      setActionBusyId(null);
    }
  };

  const statusBadge = (label: string) => {
    const map: Record<string, { bg: string; color: string }> = {
      Active: { bg: "#d1fae5", color: "#065f46" },
      Disabled: { bg: "#fee2e2", color: "#991b1b" },
      verified: { bg: "#d1fae5", color: "#065f46" },
      pending: { bg: "#fef3c7", color: "#92400e" },
      rejected: { bg: "#f1f5f9", color: "#475569" },
      suspended: { bg: "#fee2e2", color: "#991b1b" },
    };
    const style = map[label] || { bg: "#f1f5f9", color: "#475569" };
    return (
      <span style={{ background: style.bg, color: style.color, padding: "3px 10px", borderRadius: 12, fontSize: "0.8rem", fontWeight: 600 }}>
        {label}
      </span>
    );
  };

  const detail = (label: string, value?: string | null) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "7px 0", borderBottom: "1px solid #f1f5f9" }}>
      <span style={{ color: "#64748b", fontSize: 12 }}>{label}</span>
      <span style={{ fontSize: 13, textAlign: "right", wordBreak: "break-word" }}>{value || "—"}</span>
    </div>
  );

  return (
    <div className="org-vendors">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Vendor Directory</h1>
          <p style={{ color: "#64748b", fontSize: 13, marginTop: 4 }}>
            Add and manage approved vendors, merchant codes, and vendor login credentials for your organization.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => {
            setErrorMsg(null);
            setShowAddModal(true);
          }}
        >
          ➕ Add Vendor
        </button>
      </div>

      {notice && (
        <div className="callout callout--ok" role="status" style={{ marginBottom: "1rem" }}>
          {notice}
        </div>
      )}

      {actionError && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: "1rem" }}>
          <strong>Vendor update failed:</strong> {actionError}
          <button type="button" className="btn" onClick={() => setActionError(null)}>Dismiss</button>
        </div>
      )}

      {loadError && (
        <div className="callout callout--warn" role="alert" style={{ marginBottom: "1rem" }}>
          <span>Could not load vendors: {loadError}</span>
          <button type="button" className="btn" onClick={() => void loadData()}>Retry</button>
        </div>
      )}

      <div className="admin-card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {([
              { id: "all", label: "All Vendors", count: rows.length },
              { id: "active", label: "Active", count: activeCount },
              { id: "disabled", label: "Disabled", count: disabledCount },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`admin-btn ${statusFilter === tab.id ? "admin-btn--primary" : "admin-btn--secondary"}`}
                style={{ fontSize: "0.85rem", padding: "0.4rem 0.8rem" }}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>
          <div style={{ minWidth: 260, flex: 1 }}>
            <input
              type="text"
              className="admin-input"
              placeholder="Search by name, merchant code, email, category, or UPI ID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading vendor directory…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>
            {rows.length === 0 ? "No vendors yet. Click Add Vendor to register your first vendor." : "No vendors match your search."}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Merchant Code</th>
                  <th style={{ padding: "12px 16px" }}>Vendor / Contact</th>
                  <th style={{ padding: "12px 16px" }}>Category</th>
                  <th style={{ padding: "12px 16px" }}>UPI ID</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Added</th>
                  <th style={{ padding: "12px 16px" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.key} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Merchant Code" style={{ padding: "12px 16px", fontFamily: "monospace", fontWeight: 700, color: "#4f46e5" }}>
                      {row.vendor_code}
                    </td>
                    <td data-label="Vendor / Contact" style={{ padding: "12px 16px" }}>
                      <div style={{ fontWeight: 600, color: "#1e293b" }}>{row.name}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {row.email || "No email"} {row.phone ? `· ${row.phone}` : ""}
                      </div>
                    </td>
                    <td data-label="Category" style={{ padding: "12px 16px", fontSize: 13 }}>
                      {row.category || "—"}
                    </td>
                    <td data-label="UPI ID" style={{ padding: "12px 16px", fontSize: 12, color: "#64748b", fontFamily: "monospace" }}>
                      {row.upi_id || "—"}
                    </td>
                    <td data-label="Status" style={{ padding: "12px 16px" }}>
                      {statusBadge(row.statusLabel)}
                    </td>
                    <td data-label="Added" style={{ padding: "12px 16px", fontSize: 12, color: "#64748b" }}>
                      {row.created_at ? String(row.created_at).slice(0, 10) : "—"}
                    </td>
                    <td data-label="Actions" style={{ padding: "12px 16px" }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() => setSelectedVendor(row)}
                        >
                          View profile
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          disabled={row.account_id === undefined || actionBusyId === row.key}
                          title={row.account_id === undefined ? "No vendor login account" : undefined}
                          onClick={() => void handleToggleAccess(row)}
                        >
                          {actionBusyId === row.key ? "Saving…" : row.account_id === undefined ? "No login" : row.login_active ? "Disable" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddModal && (
        <div className="admin-modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="admin-modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Add Vendor</h3>
            <p className="admin-modal__sub">Register a vendor with merchant code, category, and login credentials</p>

            {errorMsg && (
              <div className="callout callout--warn" style={{ marginBottom: "1rem" }}>
                <strong>Error:</strong> {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
                <div className="admin-field">
                  <label>Vendor Name *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    placeholder="e.g. Taj Hotels / Ola Cabs"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Email *</label>
                  <input
                    type="email"
                    className="admin-input"
                    required
                    autoComplete="off"
                    placeholder="vendor@example.com"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Phone Number *</label>
                  <input
                    type="tel"
                    className="admin-input"
                    required
                    placeholder="e.g. +91 9876543210"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Merchant Code *</label>
                  <input
                    type="text"
                    className="admin-input"
                    required
                    placeholder="e.g. TAJ001"
                    value={form.merchant_code}
                    onChange={(e) => setForm({ ...form, merchant_code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="admin-field">
                  <label>Password *</label>
                  <input
                    type={showPassword ? "text" : "password"}
                    className="admin-input"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    placeholder="At least 12 characters"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginTop: 6 }}>
                    <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
                    Show password
                  </label>
                </div>
                <div className="admin-field">
                  <label>Category *</label>
                  <select
                    className="admin-input"
                    value={form.categorySelect}
                    onChange={(e) => setForm({ ...form, categorySelect: e.target.value })}
                  >
                    {CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value={CUSTOM_CATEGORY_VALUE}>Other (Type custom category)</option>
                  </select>
                  {form.categorySelect === CUSTOM_CATEGORY_VALUE && (
                    <input
                      type="text"
                      className="admin-input"
                      style={{ marginTop: 8 }}
                      required
                      placeholder="Type category (e.g. Logistics, Cloud)"
                      value={form.customCategory}
                      onChange={(e) => setForm({ ...form, customCategory: e.target.value })}
                    />
                  )}
                </div>
                <div className="admin-field">
                  <label>UPI ID (optional)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. vendor@okicici"
                    value={form.upi_id}
                    onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Address (optional)</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="Street, city, state"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
                <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={submitting}>
                  {submitting ? "Saving…" : "Save Vendor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedVendor && (
        <div className="admin-modal-overlay" onClick={() => setSelectedVendor(null)}>
          <div className="admin-modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <h3>Vendor Profile</h3>
            <p className="admin-modal__sub">{selectedVendor.vendor_code} · {selectedVendor.category}</p>

            <div style={{ marginBottom: 16 }}>
              {detail("Vendor Name", selectedVendor.name)}
              {detail("Email", selectedVendor.email)}
              {detail("Phone Number", selectedVendor.phone || selectedVendor.directory?.phone)}
              {detail("Merchant Code", selectedVendor.vendor_code)}
              {detail("Category", selectedVendor.category)}
              {detail("UPI ID", selectedVendor.upi_id || selectedVendor.directory?.upi_id)}
              {detail("Address", selectedVendor.address || selectedVendor.directory?.address)}
              {detail("Login Status", selectedVendor.account_id === undefined ? "No login account" : selectedVendor.login_active ? "Active" : "Disabled")}
              {detail("Added", selectedVendor.created_at ? String(selectedVendor.created_at).slice(0, 10) : "")}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setSelectedVendor(null)}>
                Close
              </button>
              {selectedVendor.account_id !== undefined && (
                <button
                  type="button"
                  className="admin-btn admin-btn--primary"
                  disabled={actionBusyId === selectedVendor.key}
                  onClick={() => void handleToggleAccess(selectedVendor)}
                >
                  {actionBusyId === selectedVendor.key
                    ? "Saving…"
                    : selectedVendor.login_active ? "Disable vendor" : "Activate vendor"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
