import { useState } from "react";
import type { PlatformStats, CompanyInfo } from "../AdminDashboard";
import { apiRequest } from "../../../lib/auth";

interface AdminCompaniesProps {
  stats: PlatformStats | null;
  loading: boolean;
  onRefresh?: () => void;
}

const formatINR = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function AdminCompanies({ stats, loading, onRefresh }: AdminCompaniesProps) {
  const [filter, setFilter] = useState<"all" | "active" | "suspended" | "inactive">("all");
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading || !stats) {
    return <div className="admin-loading">Loading live companies…</div>;
  }

  const companies = stats.companies.filter((c) => {
    const matchesFilter = filter === "all" || c.status === filter;
    const matchesSearch = c.name.toLowerCase().includes(search.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const handleAddCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompanyName.trim()) return setError("Company name is required.");
    setError(null);
    setSaving(true);
    try {
      await apiRequest("/api/admin/companies", {
        method: "POST",
        body: JSON.stringify({ name: newCompanyName.trim() }),
      });
      setNewCompanyName("");
      setShowAddModal(false);
      onRefresh?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <div>
          <h1>Companies Management</h1>
          <p>Monitor and manage all registered companies on the platform</p>
        </div>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          style={{ width: "auto", padding: "0 20px" }}
          onClick={() => setShowAddModal(true)}
        >
          + Add Company
        </button>
      </div>

      <div className="admin-page__toolbar">
        <div className="admin-search-box">
          <input
            type="text"
            placeholder="Search companies..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="admin-filter-tabs">
          {(["all", "active", "suspended", "inactive"] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`admin-filter-tab ${filter === f ? "admin-filter-tab--active" : ""}`}
              onClick={() => setFilter(f)}
            >
              {f.charAt(0).toUpperCase() + f.slice(1)}
              {f === "all" && ` (${stats.totalCompanies})`}
              {f === "active" && ` (${stats.activeCompanies})`}
              {f === "suspended" && ` (${stats.suspendedCompanies})`}
              {f === "inactive" && ` (${stats.inactiveCompanies})`}
            </button>
          ))}
        </div>
      </div>

      <div className="admin-table-container">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Company Name</th>
              <th>Status</th>
              <th>Users</th>
              <th>Total Payments</th>
              <th>Registered</th>
            </tr>
          </thead>
          <tbody>
            {companies.map((company) => (
              <CompanyRow key={company.id} company={company} />
            ))}
          </tbody>
        </table>
        {companies.length === 0 && (
          <div className="admin-table__empty">
            <p>No companies found.</p>
            <button
              type="button"
              className="admin-btn admin-btn--outline"
              style={{ width: "auto", margin: "12px auto 0", padding: "0 16px" }}
              onClick={() => setShowAddModal(true)}
            >
              + Register First Company
            </button>
          </div>
        )}
      </div>

      {showAddModal && (
        <div className="admin-modal-overlay">
          <div className="admin-modal">
            <h3>Add New Company</h3>
            <p className="admin-modal__sub">Register an organization on Rupee Vault</p>
            <form onSubmit={handleAddCompany}>
              <label className="admin-field-label">Company Name</label>
              <input
                type="text"
                className="admin-setting-input"
                style={{ width: "100%", maxWidth: "none", marginBottom: 16 }}
                placeholder="e.g. Acme Corp India"
                value={newCompanyName}
                onChange={(e) => setNewCompanyName(e.target.value)}
                autoFocus
              />
              {error && <p className="admin-form-error">{error}</p>}
              <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
                <button type="submit" className="admin-btn admin-btn--primary" disabled={saving}>
                  {saving ? "Adding…" : "Add Company"}
                </button>
                <button type="button" className="admin-btn admin-btn--outline" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function CompanyRow({ company }: { company: CompanyInfo }) {
  const statusClass = company.status === "active" ? "admin-status--active"
    : company.status === "suspended" ? "admin-status--suspended"
    : "admin-status--inactive";

  return (
    <tr>
      <td>
        <div className="admin-company-cell">
          <div className="admin-company-cell__avatar">{company.name.charAt(0).toUpperCase()}</div>
          <span>{company.name}</span>
        </div>
      </td>
      <td><span className={`admin-status ${statusClass}`}>{company.status}</span></td>
      <td>{company.userCount}</td>
      <td>{formatINR(company.totalPaymentsPaise)}</td>
      <td>{new Date(company.createdAt).toLocaleDateString("en-IN")}</td>
    </tr>
  );
}
