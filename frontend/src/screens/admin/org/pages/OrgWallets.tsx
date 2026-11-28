import { useState, useEffect } from "react";
import { fetchOrgWallet, type OrgWalletLedgerEntry, formatINR } from "../../../../lib/orgadmin";

const money = (value: number | null | undefined) =>
  value == null ? "Unavailable" : formatINR(value);

export default function OrgWallets() {
  const [wallet, setWallet] = useState<any>(null);
  const [ledger, setLedger] = useState<OrgWalletLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetchOrgWallet();
      if (!res?.wallet || !Array.isArray(res.ledger)) {
        throw new Error("Incomplete wallet response");
      }
      setWallet(res.wallet);
      setLedger(res.ledger);
      setLoadError(false);
    } catch {
      // Never substitute fabricated balances or an empty ledger for a failed request.
      setWallet(null);
      setLedger([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const totalFunds = wallet?.total_funds_paise;
  const availableFunds = wallet?.available_paise;
  const allocatedFunds = wallet?.allocated_paise;
  const reservedFunds = wallet?.reserved_paise;
  const totalExpenses = wallet?.total_expenses_paise;

  return (
    <div className="org-wallets">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Corporate Wallet & Treasury Management</h1>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          style={{
            marginBottom: "1.5rem",
            padding: "12px 16px",
            borderRadius: 10,
            border: "1px solid #fecaca",
            background: "#fef2f2",
            color: "#991b1b",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            fontSize: 13,
          }}
        >
          <span>
            <strong>Could not load the corporate wallet and ledger.</strong> Balances and transactions are unavailable.
          </span>
          <button
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={() => void loadData()}
            disabled={loading}
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {/* Wallet Balances KPI Grid */}
      <div className="admin-kpi-grid" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Total Company Funds</span>
            <span style={{ fontSize: 22 }}>🏦</span>
          </div>
          <div className="admin-kpi-card__value">{money(totalFunds)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#64748b" }}>
            Total provisioned corporate capital
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Available Balance</span>
            <span style={{ fontSize: 22 }}>💰</span>
          </div>
          <div className="admin-kpi-card__value" style={{ color: "#10b981" }}>{money(availableFunds)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#10b981" }}>
            Unrestricted liquid reserves
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Allocated Funds</span>
            <span style={{ fontSize: 22 }}>⚖️</span>
          </div>
          <div className="admin-kpi-card__value" style={{ color: "#4f46e5" }}>{money(allocatedFunds)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#4f46e5" }}>
            Assigned to employee allowances
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Reserved Balance</span>
            <span style={{ fontSize: 22 }}>🔒</span>
          </div>
          <div className="admin-kpi-card__value" style={{ color: "#f59e0b" }}>{money(reservedFunds)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#f59e0b" }}>
            Pending finance review
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-card__top">
            <span className="admin-kpi-card__label">Total Expenses</span>
            <span style={{ fontSize: 22 }}>📊</span>
          </div>
          <div className="admin-kpi-card__value" style={{ color: "#64748b" }}>{money(totalExpenses)}</div>
          <div className="admin-kpi-card__meta" style={{ color: "#64748b" }}>
            Total settled disbursements
          </div>
        </div>
      </div>

      {/* Security Banner */}
      <div className="admin-card" style={{ marginBottom: "1.5rem", background: "#f8fafc", borderLeft: "4px solid #4f46e5" }}>
        <div style={{ fontSize: 13, lineHeight: 1.6, color: "#334155" }}>
          🛡️ <strong>Double-Entry Ledger Governance:</strong> Direct manual modification of wallet balances is strictly prohibited. All financial updates occur through cryptographically validated backend transactions upon Finance approval of Corporate Budget policies.
        </div>
      </div>

      {/* Ledger History Table */}
      <div className="admin-card" style={{ padding: 0, overflow: "hidden" }}>
        <div className="admin-card__header" style={{ padding: "16px 20px" }}>
          <h3>📜 Double-Entry Ledger Transactions</h3>
          <span style={{ fontSize: "0.85rem", color: "#64748b" }}>Audited Treasury Logs</span>
        </div>

        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>Loading ledger transactions…</div>
        ) : loadError ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#991b1b" }}>
            Ledger unavailable — use Retry above.
          </div>
        ) : ledger.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "#64748b" }}>No ledger transactions recorded yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "12px 16px" }}>Timestamp</th>
                  <th style={{ padding: "12px 16px" }}>Type</th>
                  <th style={{ padding: "12px 16px" }}>Description</th>
                  <th style={{ padding: "12px 16px" }}>Reference ID</th>
                  <th style={{ padding: "12px 16px" }}>Amount</th>
                  <th style={{ padding: "12px 16px" }}>Balance After</th>
                  <th style={{ padding: "12px 16px" }}>Initiator</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td data-label="Timestamp" style={{ padding: "12px 16px", color: "#64748b", fontSize: 12, whiteSpace: "nowrap" }}>
                      {new Date(entry.created_at).toLocaleString("en-IN")}
                    </td>
                    <td data-label="Type" style={{ padding: "12px 16px" }}>
                      <span
                        style={{
                          background: entry.type === "deposit" ? "#d1fae5" : entry.type === "allocation" ? "#e0e7ff" : "#fee2e2",
                          color: entry.type === "deposit" ? "#065f46" : entry.type === "allocation" ? "#3730a3" : "#991b1b",
                          padding: "2px 8px",
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                          textTransform: "uppercase",
                        }}
                      >
                        {entry.type}
                      </span>
                    </td>
                    <td data-label="Description" style={{ padding: "12px 16px", fontWeight: 600, color: "#1e293b", fontSize: 13 }}>
                      {entry.description}
                    </td>
                    <td data-label="Reference ID" style={{ padding: "12px 16px", fontFamily: "monospace", fontSize: 12, color: "#4f46e5" }}>
                      {entry.reference_id || "—"}
                    </td>
                    <td data-label="Amount" style={{ padding: "12px 16px", fontWeight: 700, color: entry.type === "deposit" ? "#10b981" : "#4f46e5" }}>
                      {entry.type === "deposit" ? "+" : "-"}{formatINR(entry.amount_paise)}
                    </td>
                    <td data-label="Balance After" style={{ padding: "12px 16px", fontWeight: 600, fontSize: 13 }}>
                      {formatINR(entry.balance_after_paise)}
                    </td>
                    <td data-label="Initiator" style={{ padding: "12px 16px", fontSize: 12, color: "#64748b" }}>
                      {entry.actor_email || "System"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

