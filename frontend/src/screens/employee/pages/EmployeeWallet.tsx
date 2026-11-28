import { useState, useEffect } from "react";
import { employeeApi, type EmployeeWalletData } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";
import {
  CheckCircleIcon,
  HistoryNavIcon,
  AlertCircleIcon,
  ShieldLogo,
  BookIcon,
} from "../../../components/Icons";

export default function EmployeeWallet() {
  const [data, setData] = useState<EmployeeWalletData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadWallet();
  }, []);

  const loadWallet = async () => {
    setLoading(true);
    try {
      const res = await employeeApi.getWallet();
      setData(res);
    } catch (err) {
      console.error("Failed to load wallet data", err);
    } finally {
      setLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
        Loading wallet balances and sub-ledger...
      </div>
    );
  }

  const balance = data?.balance || {
    total_allocated_paise: 0,
    available_balance_paise: 0,
    total_spent_paise: 0,
    reserved_paise: 0,
  };

  const policies = data?.policies || [];
  const ledger = data?.ledger || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Wallet Card Header */}
      <div
        className="admin-card"
        style={{
          background: "linear-gradient(135deg, #452267 0%, #51449d 50%, #285f80 100%)",
          color: "#ffffff",
          padding: "26px",
          borderRadius: "16px",
          boxShadow: "0 10px 25px -5px rgba(69, 34, 103, 0.4)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
              <ShieldLogo size={24} />
              <span style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "1px", opacity: 0.9 }}>
                Reserve Bank of India &bull; Corporate Digital Rupee (e₹-C)
              </span>
            </div>
            <div style={{ fontSize: "14px", opacity: 0.85 }}>Available Corporate Balance</div>
            <div style={{ fontSize: "36px", fontWeight: 800, marginTop: "4px", color: "#38bdf8", letterSpacing: "0.5px" }}>
              {formatINR(balance.available_balance_paise)}
            </div>
          </div>

          <div style={{ background: "rgba(255, 255, 255, 0.12)", padding: "12px 18px", borderRadius: "10px", backdropFilter: "blur(4px)" }}>
            <div style={{ fontSize: "11px", opacity: 0.8 }}>Wallet Status</div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "#4ade80", display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
              <CheckCircleIcon size={16} />
              ACTIVE &amp; VERIFIED
            </div>
            <div style={{ fontSize: "10px", opacity: 0.7, marginTop: "4px" }}>
              Double-entry corporate sub-ledger
            </div>
          </div>
        </div>

        {/* 3 mini stats inside banner */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "14px",
            marginTop: "24px",
            paddingTop: "20px",
            borderTop: "1px solid rgba(255, 255, 255, 0.15)",
          }}
        >
          <div>
            <div style={{ fontSize: "12px", opacity: 0.8 }}>Total Allocated</div>
            <div style={{ fontSize: "18px", fontWeight: 700, marginTop: "2px" }}>
              {formatINR(balance.total_allocated_paise)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "12px", opacity: 0.8 }}>Total Spent</div>
            <div style={{ fontSize: "18px", fontWeight: 700, marginTop: "2px", color: "#fca5a5" }}>
              {formatINR(balance.total_spent_paise)}
            </div>
          </div>
        </div>
      </div>

      {/* Policy-wise Balance Breakdown */}
      <div className="admin-card" style={{ padding: "22px" }}>
        <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
          <BookIcon size={18} />
          Policy-Wise Balance Allocations ({policies.length})
        </h2>

        {policies.length === 0 ? (
          <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
            No corporate budget policies allocated to your wallet yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                  <th style={{ padding: "10px 14px" }}>Policy Name</th>
                  <th style={{ padding: "10px 14px" }}>Category</th>
                  <th style={{ padding: "10px 14px" }}>Allocated</th>
                  <th style={{ padding: "10px 14px" }}>Spent</th>
                  <th style={{ padding: "10px 14px" }}>Remaining</th>
                  <th style={{ padding: "10px 14px" }}>Per-Tx Limit</th>
                  <th style={{ padding: "10px 14px" }}>Daily Limit</th>
                  <th style={{ padding: "10px 14px" }}>Expiry</th>
                </tr>
              </thead>
              <tbody>
                {policies.map((p) => (
                  <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td data-label="Policy Name" style={{ padding: "12px 14px", fontWeight: 600, color: "#1e1b4b" }}>
                      {p.policy_name}
                    </td>
                    <td data-label="Category" style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "10px",
                          background: "#ede9fe",
                          color: "#7c3aed",
                        }}
                      >
                        {p.policy_type}
                      </span>
                    </td>
                    <td data-label="Allocated" style={{ padding: "12px 14px", fontWeight: 600 }}>{formatINR(p.allocated_paise)}</td>
                    <td data-label="Spent" style={{ padding: "12px 14px", color: "#e11d48", fontWeight: 600 }}>{formatINR(p.used_paise)}</td>
                    <td data-label="Remaining" style={{ padding: "12px 14px", color: "#059669", fontWeight: 700 }}>{formatINR(p.remaining_paise)}</td>
                    <td data-label="Per-Tx Limit" style={{ padding: "12px 14px", color: "#64748b" }}>
                      {p.per_tx_limit_paise > 0 ? formatINR(p.per_tx_limit_paise) : "None"}
                    </td>
                    <td data-label="Daily Limit" style={{ padding: "12px 14px", color: "#64748b" }}>
                      {p.daily_spending_limit_paise > 0 ? formatINR(p.daily_spending_limit_paise) : "None"}
                    </td>
                    <td data-label="Expiry" style={{ padding: "12px 14px", color: "#64748b" }}>{p.expiry_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Real-time Ledger Audit Trail */}
      <div className="admin-card" style={{ padding: "22px" }}>
        <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
          <HistoryNavIcon size={18} />
          Real-Time Wallet Ledger Audit Trail
        </h2>

        {ledger.length === 0 ? (
          <div style={{ padding: "30px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "8px" }}>
            No ledger entries recorded yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                  <th style={{ padding: "10px 14px" }}>Date &amp; Time</th>
                  <th style={{ padding: "10px 14px" }}>Entry Type</th>
                  <th style={{ padding: "10px 14px" }}>Direction</th>
                  <th style={{ padding: "10px 14px" }}>Details</th>
                  <th style={{ padding: "10px 14px" }}>Reference</th>
                  <th style={{ padding: "10px 14px", textAlign: "right" }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td data-label="Date & Time" style={{ padding: "12px 14px", color: "#64748b", whiteSpace: "nowrap" }}>
                      {new Date(entry.created_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td data-label="Entry Type" style={{ padding: "12px 14px", fontWeight: 600 }}>{entry.type}</td>
                    <td data-label="Direction" style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "10px",
                          background: entry.direction === "CREDIT" ? "#ecfdf5" : "#fef2f2",
                          color: entry.direction === "CREDIT" ? "#059669" : "#dc2626",
                        }}
                      >
                        {entry.direction}
                      </span>
                    </td>
                    <td data-label="Details" style={{ padding: "12px 14px", color: "#1e1b4b" }}>{entry.details}</td>
                    <td data-label="Reference" style={{ padding: "12px 14px", color: "#64748b", fontFamily: "monospace" }}>
                      {entry.reference}
                    </td>
                    <td
                      data-label="Amount"
                      style={{
                        padding: "12px 14px",
                        textAlign: "right",
                        fontWeight: 700,
                        color: entry.direction === "CREDIT" ? "#059669" : "#e11d48",
                      }}
                    >
                      {entry.direction === "CREDIT" ? "+" : "-"}
                      {formatINR(entry.amount_paise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Spending Rules & Limitations */}
      <div className="admin-card" style={{ padding: "22px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
        <h3 style={{ margin: "0 0 12px", fontSize: "15px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
          <AlertCircleIcon size={18} />
          Corporate Spending Rules &amp; Limitations
        </h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px", fontSize: "13px", color: "#475569" }}>
          <div style={{ padding: "12px", background: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
            <strong style={{ color: "#1e1b4b" }}>Merchant Category Locking:</strong>
            <p style={{ margin: "4px 0 0", lineHeight: "1.4" }}>
              Payments can only be executed at vendors matching your active policy's authorized categories (e.g., Travel, Meals, Hotels).
            </p>
          </div>
          <div style={{ padding: "12px", background: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
            <strong style={{ color: "#1e1b4b" }}>Per-Transaction &amp; Daily Caps:</strong>
            <p style={{ margin: "4px 0 0", lineHeight: "1.4" }}>
              Transactions exceeding per-tx or daily caps will be rejected automatically with an alert.
            </p>
          </div>
          <div style={{ padding: "12px", background: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
            <strong style={{ color: "#1e1b4b" }}>Automated Policy Expiry Clawback:</strong>
            <p style={{ margin: "4px 0 0", lineHeight: "1.4" }}>
              When a policy validity period expires, any remaining unspent allowance automatically returns to the organization treasury.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
