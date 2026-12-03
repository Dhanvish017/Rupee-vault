import { useState, useEffect } from "react";
import { fetchOrgWallet, formatINR } from "../../../../lib/orgadmin";

const money = (value: number | null | undefined) =>
  value == null ? "Unavailable" : formatINR(value);

export default function OrgWallets() {
  const [wallet, setWallet] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetchOrgWallet();
      if (!res?.wallet) {
        throw new Error("Incomplete wallet response");
      }
      setWallet(res.wallet);
      setLoadError(false);
    } catch {
      // Never substitute fabricated balances for a failed request.
      setWallet(null);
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
      </div>
    </div>
  );
}

