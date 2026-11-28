import type { EmployeeOverview } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";
import {
  WalletIcon,
  BookIcon,
  CameraIcon,
  HistoryNavIcon,
  CheckCircleIcon,
} from "../../../components/Icons";

interface EmployeeOverviewProps {
  data: EmployeeOverview | null;
  loading: boolean;
  onNavigate: (page: any, extra?: any) => void;
  onRefresh?: () => void;
  searchQuery?: string;
}

export default function EmployeeOverviewTab({
  data,
  loading,
  onNavigate,
  onRefresh,
  searchQuery,
}: EmployeeOverviewProps) {
  if (loading && !data) {
    return (
      <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
        <div style={{ fontSize: "16px", fontWeight: 500 }}>Loading employee overview...</div>
      </div>
    );
  }

  // A missing/incomplete payload is an error, not a set of legitimate zero metrics.
  const numericFields = [
    data?.metrics?.total_allocated_paise,
    data?.metrics?.available_balance_paise,
    data?.metrics?.total_spent_paise,
    data?.metrics?.reserved_paise,
    data?.metrics?.active_policies_count,
    data?.metrics?.transactions_count,
    data?.walletSummary?.total_allocated_paise,
    data?.walletSummary?.available_balance_paise,
    data?.walletSummary?.total_spent_paise,
    data?.walletSummary?.reserved_paise,
  ];
  const hasOverview =
    !!data &&
    !!data.metrics &&
    !!data.walletSummary &&
    Array.isArray(data.activePolicies) &&
    numericFields.every((value) => typeof value === "number" && Number.isFinite(value));

  if (!hasOverview || !data) {
    return (
      <div
        role="alert"
        style={{
          margin: "24px",
          padding: "40px 24px",
          textAlign: "center",
          background: "#fef2f2",
          border: "1px solid #fecaca",
          borderRadius: 12,
          color: "#991b1b",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
          Overview unavailable — Retry
        </div>
        <div style={{ fontSize: 13, marginBottom: 18, color: "#7f1d1d" }}>
          Employee metrics and wallet data could not be loaded. No placeholder figures are shown.
        </div>
        {onRefresh && (
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        )}
      </div>
    );
  }

  const metrics = data.metrics;
  const walletSummary = data.walletSummary;
  const query = (searchQuery ?? "").trim().toLowerCase();
  const activePolicies = data.activePolicies.filter(
    (pol) =>
      !query ||
      String(pol.policy_name ?? "").toLowerCase().includes(query) ||
      String(pol.policy_type ?? "").toLowerCase().includes(query)
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header matching Super Admin / Org Admin Overview */}
      <div className="admin-overview__header" style={{ marginBottom: "0.5rem" }}>
        <div>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#1e293b", margin: 0 }}>
            Employee Dashboard
          </h1>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => onNavigate("scan-pay")}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <CameraIcon size={16} /> Scan & Pay QR
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={() => onNavigate("wallet")}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <WalletIcon size={16} /> View Wallet
          </button>
        </div>
      </div>

      {/* 6 Summary Cards */}
      <div
        className="admin-kpi-grid"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "16px",
        }}
      >
        {/* Card 1: Total Allocated Funds */}
        <div className="admin-card" style={{ padding: "18px 20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              Total Allocated Funds
            </span>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "rgba(99, 102, 241, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#6366f1" }}>
              <WalletIcon size={18} />
            </div>
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#1e1b4b" }}>
            {formatINR(metrics.total_allocated_paise)}
          </div>
        </div>

        {/* Card 2: Available Balance */}
        <div className="admin-card" style={{ padding: "18px 20px", borderLeft: "4px solid #10b981" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              Available Balance
            </span>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "rgba(16, 185, 129, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#10b981" }}>
              <CheckCircleIcon size={18} />
            </div>
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#065f46" }}>
            {formatINR(metrics.available_balance_paise)}
          </div>
        </div>

        {/* Card 3: Total Amount Spent */}
        <div className="admin-card" style={{ padding: "18px 20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              Total Amount Spent
            </span>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "rgba(244, 63, 94, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#f43f5e" }}>
              <HistoryNavIcon size={18} />
            </div>
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#1e1b4b" }}>
            {formatINR(metrics.total_spent_paise)}
          </div>
        </div>

        {/* Card 4: Number of Active Policies */}
        <div className="admin-card" style={{ padding: "18px 20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              Active Policies
            </span>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "rgba(59, 130, 246, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#3b82f6" }}>
              <BookIcon size={18} />
            </div>
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#1e1b4b" }}>
            {metrics.active_policies_count}
          </div>
        </div>

        {/* Card 5: Number of Transactions */}
        <div className="admin-card" style={{ padding: "18px 20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, textTransform: "uppercase" }}>
              Total Transactions
            </span>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "rgba(168, 85, 247, 0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "#a855f7" }}>
              <HistoryNavIcon size={18} />
            </div>
          </div>
          <div style={{ fontSize: "22px", fontWeight: 700, color: "#1e1b4b" }}>
            {metrics.transactions_count}
          </div>
        </div>
      </div>

      {/* Grid: Wallet Summary & Active Policies */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "20px" }}>
        {/* A. Wallet Summary Card */}
        <div className="admin-card" style={{ padding: "22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
              <WalletIcon size={18} />
              Wallet Summary
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("wallet")}
              className="admin-btn admin-btn--outline"
              style={{ fontSize: "12px", padding: "5px 10px" }}
            >
              View Wallet Details &rarr;
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", background: "#f8fafc", borderRadius: "8px" }}>
              <span style={{ fontSize: "13px", color: "#64748b" }}>Total Allocated Amount:</span>
              <span style={{ fontSize: "14px", fontWeight: 600, color: "#1e1b4b" }}>
                {formatINR(walletSummary.total_allocated_paise)}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", background: "#ecfdf5", borderRadius: "8px" }}>
              <span style={{ fontSize: "13px", color: "#065f46", fontWeight: 500 }}>Available Balance:</span>
              <span style={{ fontSize: "15px", fontWeight: 700, color: "#047857" }}>
                {formatINR(walletSummary.available_balance_paise)}
              </span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", background: "#f8fafc", borderRadius: "8px" }}>
              <span style={{ fontSize: "13px", color: "#64748b" }}>Amount Spent:</span>
              <span style={{ fontSize: "14px", fontWeight: 600, color: "#e11d48" }}>
                {formatINR(walletSummary.total_spent_paise)}
              </span>
            </div>
            {walletSummary.upcoming_expiry && (
              <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", background: "#fffbeb", borderRadius: "8px", border: "1px solid #fef3c7" }}>
                <span style={{ fontSize: "13px", color: "#92400e", fontWeight: 500 }}>Upcoming Policy Expiry:</span>
                <span style={{ fontSize: "13px", fontWeight: 700, color: "#b45309" }}>
                  {walletSummary.upcoming_expiry}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* B. Active Policies Card */}
        <div className="admin-card" style={{ padding: "22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
              <BookIcon size={18} />
              Active Policies ({activePolicies.length}
              {query ? ` of ${data.activePolicies.length}` : ""})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("policies")}
              className="admin-btn admin-btn--outline"
              style={{ fontSize: "12px", padding: "5px 10px" }}
            >
              All Policies &rarr;
            </button>
          </div>

          {activePolicies.length === 0 ? (
            <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
              <div style={{ fontSize: "14px", fontWeight: 500 }}>
                {query
                  ? `No active policies match “${searchQuery?.trim()}”.`
                  : "No active corporate policies assigned."}
              </div>
              {!query && (
                <div style={{ fontSize: "12px", marginTop: "4px" }}>
                  Ask your Organization Administrator or Finance Team to allocate a policy.
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {activePolicies.slice(0, 3).map((pol) => {
                const allocated = Number(pol.emp_allocated_paise || pol.allocated_amount_paise || 0);
                const used = Number(pol.emp_used_paise || pol.used_amount_paise || 0);
                const remaining = Math.max(0, allocated - used);
                const pct = allocated > 0 ? Math.min(100, Math.round((used / allocated) * 100)) : 0;

                return (
                  <div
                    key={pol.id}
                    onClick={() => onNavigate("policies", { selectedPolicyId: pol.id })}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "8px",
                      border: "1px solid #e2e8f0",
                      background: "#ffffff",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                      <span style={{ fontWeight: 600, fontSize: "14px", color: "#1e1b4b" }}>
                        {pol.policy_name}
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "12px",
                          background: "#ecfdf5",
                          color: "#059669",
                        }}
                      >
                        {pol.policy_type}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#64748b", marginBottom: "6px" }}>
                      <span>Remaining: <strong style={{ color: "#059669" }}>{formatINR(remaining)}</strong></span>
                      <span>Expires: <strong>{pol.expiry_date}</strong></span>
                    </div>
                    {/* Progress Bar */}
                    <div style={{ height: "6px", width: "100%", background: "#f1f5f9", borderRadius: "3px", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${pct}%`,
                          background: pct > 85 ? "#ef4444" : pct > 60 ? "#f59e0b" : "#6366f1",
                          borderRadius: "3px",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
