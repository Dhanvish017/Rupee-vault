import { useCallback, useEffect, useState } from "react";
import { LoadError, errorMessage, type PlatformStats } from "../AdminDashboard";
import { apiRequest, downloadAuditCsv } from "../../../lib/auth";

const formatINR = (paise: number) => {
  const rupees = paise / 100;
  if (rupees >= 10000000) return `₹${(rupees / 10000000).toFixed(2)}Cr`;
  if (rupees >= 100000) return `₹${(rupees / 100000).toFixed(2)}L`;
  return `₹${rupees.toLocaleString("en-IN")}`;
};

export default function AdminReports() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Only this screen needs the legacy aggregates (funds, expenses, categories,
  // company rows); the dashboard/overview use /api/superadmin/dashboard-stats.
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<PlatformStats>("/api/admin/platform-stats");
      setStats(data);
    } catch (err) {
      setStats(null);
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAuditDownload = async () => {
    setExportError(null);
    try {
      await downloadAuditCsv();
    } catch (err) {
      setExportError(errorMessage(err));
    }
  };

  if (loading) {
    return <div className="admin-loading">Loading live reports…</div>;
  }

  if (!stats) {
    return (
      <div className="admin-page">
        <LoadError
          label="Unable to load reports"
          message={error ?? "Report data could not be loaded."}
          onRetry={() => void loadData()}
        />
      </div>
    );
  }

  const downloadCompaniesCsv = () => {
    const headers = ["Company Name", "Status", "Users", "Total Paid (paise)", "Registered Date"];
    const rows = stats.companies.map((c) => [
      `"${c.name.replace(/"/g, '""')}"`,
      c.status,
      c.userCount,
      c.totalPaymentsPaise,
      c.createdAt,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `companies_report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const downloadSummaryCsv = () => {
    const lines = [
      ["Metric", "Value"],
      ["Total Companies", stats.totalCompanies],
      ["Active Companies", stats.activeCompanies],
      ["Total Users", stats.totalUsers],
      ["Total Transactions", stats.totalTransactions],
      ["Total Expenses (paise)", stats.totalExpensesPaise],
      ["Success Rate (%)", stats.successRate],
      ["Failed Rate (%)", stats.failedRate],
      ["Generated At", new Date().toISOString()],
    ];
    const csvContent = "data:text/csv;charset=utf-8," + lines.map((r) => r.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `platform_summary_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <div>
          <h1>Reports & Analytics</h1>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="admin-report-summary">
        <div className="admin-report-card">
          <h4>Total Company Funds</h4>
          <p className="admin-report-card__value">{formatINR(stats.totalFundsPaise)}</p>
        </div>
        <div className="admin-report-card">
          <h4>Total Platform Expenses</h4>
          <p className="admin-report-card__value">{formatINR(stats.totalExpensesPaise)}</p>
        </div>
        <div className="admin-report-card">
          <h4>Total Transactions</h4>
          <p className="admin-report-card__value">{stats.totalTransactions.toLocaleString()}</p>
        </div>
        <div className="admin-report-card">
          <h4>Success Rate</h4>
          <p className="admin-report-card__value">{stats.successRate}%</p>
        </div>
      </div>

      {/* Report Exports */}
      <div className="admin-card" style={{ marginTop: 24 }}>
        <div className="admin-card__header">
          <h3>Download Live Platform Reports</h3>
        </div>
        {exportError && (
          <LoadError
            label="Audit CSV download failed"
            message={exportError}
            onRetry={() => void handleAuditDownload()}
            retryLabel="Try Again"
          />
        )}
        <div className="admin-report-actions">
          <button type="button" className="admin-report-action-btn" onClick={() => void handleAuditDownload()}>
            📥 Download Audit Log (CSV)
          </button>
          <button type="button" className="admin-report-action-btn" onClick={downloadCompaniesCsv}>
            📥 Download Companies Directory (CSV)
          </button>
          <button type="button" className="admin-report-action-btn" onClick={downloadSummaryCsv}>
            📥 Download Platform Summary (CSV)
          </button>
        </div>
      </div>

      {/* Live Category Breakdown */}
      <div className="admin-card" style={{ marginTop: 24 }}>
        <div className="admin-card__header">
          <h3>Category Expense Distribution</h3>
        </div>
        {stats.spendingCategories.length > 0 ? (
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {stats.spendingCategories.map((cat) => (
                  <tr key={cat.name}>
                    <td data-label="Category">
                      <span className="admin-legend-dot" style={{ background: cat.color, marginRight: 8 }} />
                      <strong>{cat.name}</strong>
                    </td>
                    <td data-label="Share">{cat.percentage}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="admin-table__empty">No categorized payments recorded yet.</p>
        )}
      </div>
    </div>
  );
}
