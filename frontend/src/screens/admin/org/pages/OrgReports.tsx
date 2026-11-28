import { useState, useEffect } from "react";
import { fetchOrgReports } from "../../../../lib/orgadmin";

interface ReportCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
}

const REPORT_CATEGORIES: ReportCategory[] = [
  { id: "employees", name: "Employee Directory Report", description: "Complete roster of active, inactive, and invited staff with department allocations", icon: "👥" },
  { id: "finance", name: "Finance Team & Roles Report", description: "Finance executives, approval designations, and corporate budget permissions", icon: "💼" },
  { id: "departments", name: "Department Budget Allocation Report", description: "Budgets, heads of department, and active employee counts across departments", icon: "🏢" },
  { id: "vendors", name: "Vendor & Merchant Network Report", description: "Registered vendors, MCC codes, bank details, and verification status", icon: "🏪" },
  { id: "wallet", name: "Company Treasury & Wallets Report", description: "Treasury balances, reserved funds, allocated balances, and double-entry ledger", icon: "👛" },
  { id: "policies", name: "Corporate Budget Policies Report", description: "Maker-checker policy submissions, approval states, and expiry horizons", icon: "⚖️" },
  { id: "ledger", name: "Policy Allocation Ledger Report", description: "Audit trail of debits and credits executed upon Finance approvals", icon: "📖" },
  { id: "allowances", name: "Employee Allowance Distribution Report", description: "Corporate allowances credited to employee balances for business expenses", icon: "💳" },
  { id: "services", name: "Service Enablement & Compliance Report", description: "Status of 18 enterprise service modules, automated bills, and utility access", icon: "🔌" },
  { id: "subscription", name: "Subscription & Billing Ledger Report", description: "Current tier limits, renewal requests, and corporate plan lifecycle", icon: "📑" },
  { id: "security", name: "Security & Access Logs Report", description: "Password resets, credential updates, and account status transitions", icon: "🛡️" },
  { id: "transactions", name: "Transaction Audits Report", description: "Expense clearances, merchant swipes, and statutory payment settlements", icon: "⚡" },
  { id: "variance", name: "Department Spending Variance Report", description: "Allocated budget vs actual employee voucher drawdowns by department", icon: "📊" },
  { id: "vendor_payments", name: "Vendor Payment Clearance Report", description: "Invoices settled against corporate budget allowances and utility bills", icon: "🧾" },
  { id: "spending_limits", name: "Daily Spending Limit Utilization Report", description: "Compliance with per-transaction and daily spending policy caps", icon: "⏱️" },
  { id: "expirations", name: "Policy Expiration & Timeline Report", description: "Upcoming policy maturities, clawback dates, and renewed allocations", icon: "⏳" },
  { id: "support", name: "Support Tickets & Resolutions Report", description: "Helpdesk queries, operational questions, and technical resolution SLA logs", icon: "🎫" },
];

export default function OrgReports() {
  const [selectedCategory, setSelectedCategory] = useState<string>("employees");
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("all");

  const activeCategory = REPORT_CATEGORIES.find((c) => c.id === selectedCategory) || REPORT_CATEGORIES[0];

  const loadReportData = async (catId: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchOrgReports(catId);
      setRecords(res.records || []);
    } catch (err) {
      setError((err as Error).message || "Failed to load report data.");
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReportData(selectedCategory);
  }, [selectedCategory]);

  const handleDownloadCSV = () => {
    if (!records || records.length === 0) {
      alert("No records to export.");
      return;
    }

    const headers = Object.keys(records[0]);
    const csvRows: string[] = [];

    // Header row
    csvRows.push(headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(","));

    // Data rows
    for (const row of records) {
      const values = headers.map((header) => {
        const val = row[header];
        if (val === null || val === undefined) return '""';
        if (typeof val === "object") return `"${JSON.stringify(val).replace(/"/g, '""')}"`;
        return `"${String(val).replace(/"/g, '""')}"`;
      });
      csvRows.push(values.join(","));
    }

    const csvContent = csvRows.join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `Rupee_Vault_${selectedCategory}_Report_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Filter records
  const filteredRecords = records.filter((r) => {
    if (!searchQuery) return true;
    const str = JSON.stringify(r).toLowerCase();
    return str.includes(searchQuery.toLowerCase());
  });

  const columns = records.length > 0 ? Object.keys(records[0]).slice(0, 7) : [];

  return (
    <div className="org-reports">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Corporate Reports & Compliance Audits</h1>
          <p style={{ color: "var(--admin-text-muted, #64748b)", margin: "0.25rem 0 0" }}>
            Generate and export statutory, financial, employee, and budgetary intelligence reports from live database ledgers.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={handleDownloadCSV}
            disabled={loading || records.length === 0}
            style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
          >
            📥 Export CSV ({records.length} Records)
          </button>
        </div>
      </div>

      {/* Main Layout: Categories Sidebar on Left, Data View on Right */}
      <div className="org-master-detail-grid" style={{ marginBottom: "1.5rem" }}>
        {/* Categories List */}
        <div className="admin-card" style={{ padding: "0.75rem", maxHeight: "800px", overflowY: "auto" }}>
          <h3 style={{ fontSize: "0.95rem", padding: "0.5rem 0.75rem", margin: 0, borderBottom: "1px solid #f1f5f9" }}>
            Report Catalog (17)
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem", marginTop: "0.5rem" }}>
            {REPORT_CATEGORIES.map((cat) => {
              const isSelected = cat.id === selectedCategory;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.75rem",
                    padding: "0.7rem 0.85rem",
                    borderRadius: "8px",
                    border: "none",
                    textAlign: "left",
                    cursor: "pointer",
                    backgroundColor: isSelected ? "var(--admin-primary-light, #eeebfa)" : "transparent",
                    color: isSelected ? "var(--admin-primary, #51449d)" : "#334155",
                    fontWeight: isSelected ? 600 : 400,
                    transition: "all 0.15s ease",
                  }}
                >
                  <span style={{ fontSize: "1.2rem" }}>{cat.icon}</span>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <div style={{ fontSize: "0.85rem" }}>{cat.name}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Data Preview & Controls */}
        <div>
          <div className="admin-card" style={{ marginBottom: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1rem" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span style={{ fontSize: "1.5rem" }}>{activeCategory.icon}</span>
                  <h2 style={{ margin: 0, fontSize: "1.2rem" }}>{activeCategory.name}</h2>
                </div>
                <p style={{ margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.85rem" }}>
                  {activeCategory.description}
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <span
                  style={{
                    padding: "0.3rem 0.75rem",
                    borderRadius: "20px",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    backgroundColor: "#e0e7ff",
                    color: "#3730a3",
                  }}
                >
                  {records.length} Total Rows Found
                </span>
              </div>
            </div>

            {/* Filter and Search Bar */}
            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                className="admin-input"
                placeholder="Filter within current report..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ flex: "1 1 200px", padding: "0.5rem 0.75rem", fontSize: "0.85rem" }}
              />
              <select
                className="admin-input"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                style={{ width: "auto", padding: "0.5rem 0.75rem", fontSize: "0.85rem" }}
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="30d">Last 30 Days</option>
                <option value="month">This Month</option>
              </select>
              <button
                type="button"
                className="admin-btn admin-btn--secondary admin-btn--sm"
                onClick={() => void loadReportData(selectedCategory)}
                disabled={loading}
              >
                🔄 Refresh
              </button>
            </div>
          </div>

          {/* Results Table */}
          {loading ? (
            <div className="admin-card" style={{ textAlign: "center", padding: "3rem", color: "#64748b" }}>
              Generating and parsing ledger records...
            </div>
          ) : error ? (
            <div className="admin-card" style={{ padding: "1.5rem", color: "#991b1b", backgroundColor: "#fef2f2" }}>
              {error}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="admin-card" style={{ textAlign: "center", padding: "3rem", color: "#64748b" }}>
              No records found for this report criteria.
            </div>
          ) : (
            <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table className="admin-table admin-table-responsive" style={{ margin: 0, width: "100%" }}>
                  <thead>
                    <tr>
                      {columns.map((col) => (
                        <th key={col} style={{ textTransform: "capitalize", fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                          {col.replace(/_/g, " ")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.map((row, idx) => (
                      <tr key={idx}>
                        {columns.map((col) => {
                          const val = row[col];
                          return (
                            <td key={col} data-label={col.replace(/_/g, " ")} style={{ fontSize: "0.85rem", whiteSpace: "nowrap" }}>
                              {val === null || val === undefined
                                ? "—"
                                : typeof val === "boolean"
                                  ? val ? "Yes" : "No"
                                  : typeof val === "object"
                                    ? JSON.stringify(val)
                                    : String(val)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
