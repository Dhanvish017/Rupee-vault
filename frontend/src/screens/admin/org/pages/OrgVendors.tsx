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
  bank_name?: string;
  account_number_masked?: string;
  status: string;
  statusLabel: string;
  created_at?: string | null;
  source: "directory" | "account";
  account_id?: number;
  login_active?: boolean;
  directory?: OrgVendor;
  merchant?: OrgMerchant;
};

const EMPTY_FORM = {
  name: "",
  vendor_code: "",
  category: "supplier",
  contact_person: "",
  email: "",
  password: "",
  confirm_password: "",
  phone: "",
  address: "",
  gstin: "",
  service_description: "",
  account_holder_name: "",
  bank_name: "",
  account_number: "",
  ifsc_code: "",
  status: "pending" as OrgVendor["status"],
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
    // Directory entries and vendor login accounts are separate sources; a failure
    // in one must not hide the other.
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    if (!form.name.trim()) {
      setErrorMsg("Vendor name is required.");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
      setErrorMsg("A valid vendor email is required for the login account.");
      return;
    }
    if (form.password.length < 12) {
      setErrorMsg("Password must be at least 12 characters.");
      return;
    }
    if (form.password !== form.confirm_password) {
      setErrorMsg("Password and confirm password do not match.");
      return;
    }
    setSubmitting(true);
    try {
      // Real login first: the password is applied by the backend when the user is created.
      const account = await createVendorAccount({
        full_name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      let directoryMessage = "";
      try {
        const res = await createOrgVendor({
          name: form.name.trim(),
          vendor_code: form.vendor_code.trim() || account.merchant_code,
          category: form.category.trim() || "other",
          contact_person: form.contact_person.trim() || undefined,
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          address: form.address.trim() || undefined,
          gstin: form.gstin.trim() || undefined,
          service_description: form.service_description.trim() || undefined,
          account_holder_name: form.account_holder_name.trim() || undefined,
          bank_name: form.bank_name.trim() || undefined,
          account_number: form.account_number.trim() || undefined,
          ifsc_code: form.ifsc_code.trim() || undefined,
          status: form.status,
        });
        directoryMessage = ` Directory entry: ${res.message}`;
      } catch (err) {
        directoryMessage = ` Directory entry could not be saved: ${(err as Error).message}`;
      }
      setShowAddModal(false);
      setForm({ ...EMPTY_FORM });
      setShowPassword(false);
      setNotice(`Vendor login created for ${account.email}.${directoryMessage}`);
      await loadData();
    } catch (err) {
      setErrorMsg((err as Error).message || "Could not create vendor login.");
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
      bank_name: vendor.bank_name,
      account_number_masked: vendor.account_number_masked,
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
  // A vendor with both a login and a directory entry is shown once, with the login attached.
  const rows: VendorRow[] = [
    ...directoryRows,
    ...accounts.filter((account) => !directoryRows.some((row) => row.email.toLowerCase() === account.email.toLowerCase())).map((account) => {
      const merchant = merchantFor(account.id);
      const active = account.status === "Active";
      return {
        key: `account-${account.id}`,
        id: String(account.id),
        vendor_code: merchant?.merchant_code || "—",
        name: account.name,
        email: account.email,
        phone: "",
        category: merchant?.category || "Vendor account",
        bank_name: "",
        account_number_masked: "",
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
      row.category.toLowerCase().includes(q)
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
            Vendor login accounts and directory entries for this organization. Vendor payments remain in the standalone Vendor dashboard.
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

      {/* Filter and Search Bar — matches the Super Admin Organizations layout. */}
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
              placeholder="Search by name, code, email or category…"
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
            {rows.length === 0 ? "No vendors yet. Add a vendor to start the directory." : "No vendors match your search."}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Vendor Code</th>
                  <th style={{ padding: "12px 16px" }}>Name / Contact</th>
                  <th style={{ padding: "12px 16px" }}>Category</th>
                  <th style={{ padding: "12px 16px" }}>Bank</th>
                  <th style={{ padding: "12px 16px" }}>Status</th>
                  <th style={{ padding: "12px 16px" }}>Added</th>
                  <th style={{ padding: "12px 16px" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.key} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Vendor Code" style={{ padding: "12px 16px", fontFamily: "monospace", fontWeight: 700, color: "#4f46e5" }}>
                      {row.vendor_code}
                    </td>
                    <td data-label="Name / Contact" style={{ padding: "12px 16px" }}>
                      <div style={{ fontWeight: 600, color: "#1e293b" }}>{row.name}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {row.email || "No email"} {row.phone ? `· ${row.phone}` : ""}
                      </div>
                      <span style={{ fontSize: 10, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.4 }}>
                        {row.source === "account" ? "Vendor login account" : "Directory entry"}
                      </span>
                    </td>
                    <td data-label="Category" style={{ padding: "12px 16px", fontSize: 13, textTransform: "capitalize" }}>
                      {row.category || "—"}
                    </td>
                    <td data-label="Bank" style={{ padding: "12px 16px", fontSize: 12, color: "#64748b" }}>
                      {row.bank_name || "—"}
                      {row.account_number_masked ? ` · ${row.account_number_masked}` : ""}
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

      <p style={{ marginTop: "1rem", fontSize: 12, color: "#64748b" }}>
        Merchant codes configured: {merchants.length}
      </p>

      {showAddModal && (
        <div className="admin-modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="admin-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <h3>➕ Add Vendor</h3>
            <p className="admin-modal__sub">Create a vendor login account and directory entry for this organization</p>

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
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Vendor Code</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="Generated if blank"
                    value={form.vendor_code}
                    onChange={(e) => setForm({ ...form, vendor_code: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Category</label>
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="e.g. supplier, security, utilities"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Contact Person</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.contact_person}
                    onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                  />
                </div>
                <div className="admin-field" style={{ gridColumn: "1 / -1", borderTop: "1px solid #e2e8f0", paddingTop: 14 }}>
                  <label style={{ fontWeight: 700 }}>Vendor Login Credentials</label>
                  <p style={{ fontSize: 12, color: "#64748b", margin: "4px 0 12px" }}>
                    The vendor signs in on the standalone Vendor dashboard with this email and password. Minimum 12 characters.
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                    <div className="admin-field">
                      <label>Login Email *</label>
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
                    </div>
                    <div className="admin-field">
                      <label>Confirm Password *</label>
                      <input
                        type={showPassword ? "text" : "password"}
                        className="admin-input"
                        required
                        minLength={12}
                        autoComplete="new-password"
                        placeholder="Repeat password"
                        value={form.confirm_password}
                        onChange={(e) => setForm({ ...form, confirm_password: e.target.value })}
                      />
                    </div>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginTop: 8 }}>
                    <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
                    Show password
                  </label>
                </div>
                <div className="admin-field">
                  <label>Phone</label>
                  <input
                    type="tel"
                    className="admin-input"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>GSTIN</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Status</label>
                  <select
                    className="admin-input"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as OrgVendor["status"] })}
                  >
                    <option value="pending">Pending</option>
                    <option value="verified">Verified</option>
                    <option value="rejected">Rejected</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
                  <label>Service Description</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.service_description}
                    onChange={(e) => setForm({ ...form, service_description: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Account Holder</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.account_holder_name}
                    onChange={(e) => setForm({ ...form, account_holder_name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Bank Name</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.bank_name}
                    onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>Account Number</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.account_number}
                    onChange={(e) => setForm({ ...form, account_number: e.target.value })}
                  />
                </div>
                <div className="admin-field">
                  <label>IFSC</label>
                  <input
                    type="text"
                    className="admin-input"
                    value={form.ifsc_code}
                    onChange={(e) => setForm({ ...form, ifsc_code: e.target.value })}
                  />
                </div>
                <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
                  <label>Address</label>
                  <input
                    type="text"
                    className="admin-input"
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
          <div className="admin-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <h3>Vendor Profile</h3>
            <p className="admin-modal__sub">{selectedVendor.vendor_code} · {selectedVendor.category}</p>

            <div style={{ marginBottom: 12 }}>
              <h4 style={{ fontSize: 13, marginBottom: 6 }}>Overview</h4>
              {detail("Name", selectedVendor.name)}
              {detail("Login email", selectedVendor.email)}
              {detail("Login status", selectedVendor.account_id === undefined ? "No login account" : selectedVendor.login_active ? "Active" : "Disabled")}
              {detail("Directory status", selectedVendor.directory?.status)}
              {detail("Merchant code", selectedVendor.merchant?.merchant_code || selectedVendor.vendor_code)}
              {detail("Merchant verification", selectedVendor.merchant?.verification_status)}
              {detail("Added", selectedVendor.created_at ? String(selectedVendor.created_at).slice(0, 10) : "")}
            </div>

            <div style={{ marginBottom: 12 }}>
              <h4 style={{ fontSize: 13, marginBottom: 6 }}>Contact &amp; business details</h4>
              {detail("Contact person", selectedVendor.directory?.contact_person)}
              {detail("Phone", selectedVendor.directory?.phone || selectedVendor.phone)}
              {detail("GSTIN", selectedVendor.directory?.gstin)}
              {detail("Service description", selectedVendor.directory?.service_description)}
              {detail("Address", selectedVendor.directory?.address)}
            </div>

            <div style={{ marginBottom: 16 }}>
              <h4 style={{ fontSize: 13, marginBottom: 6 }}>Bank details</h4>
              {detail("Account holder", selectedVendor.directory?.account_holder_name)}
              {detail("Bank", selectedVendor.directory?.bank_name || selectedVendor.bank_name)}
              {detail("Account number", selectedVendor.directory?.account_number_masked || selectedVendor.account_number_masked)}
              {detail("IFSC", selectedVendor.directory?.ifsc_code)}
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
