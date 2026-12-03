import { useState, useEffect } from "react";
import { employeeApi, type EmployeePolicy, type PolicyDetailResponse } from "../../../lib/employee";
import { formatINR } from "../../../lib/orgadmin";
import {
  BookIcon,
  CheckCircleIcon,
  CloseIcon,
  SearchIcon,
} from "../../../components/Icons";

interface EmployeePoliciesProps {
  initialPolicyId?: string | null;
  onNavigateToScan?: (policyId: string) => void;
}

export default function EmployeePolicies({
  initialPolicyId,
  onNavigateToScan,
}: EmployeePoliciesProps) {
  const [policies, setPolicies] = useState<EmployeePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "ACTIVE" | "EXPIRED">("ALL");
  const [search, setSearch] = useState("");

  // Detail Modal
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(initialPolicyId || null);
  const [detailData, setDetailData] = useState<PolicyDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    loadPolicies();
  }, []);

  useEffect(() => {
    if (initialPolicyId) {
      openPolicyDetail(initialPolicyId);
    }
  }, [initialPolicyId]);

  const loadPolicies = async () => {
    setLoading(true);
    try {
      const res = await employeeApi.getPolicies();
      setPolicies(res.policies || []);
    } catch (err) {
      console.error("Failed to load policies", err);
    } finally {
      setLoading(false);
    }
  };

  const openPolicyDetail = async (id: string) => {
    setSelectedPolicyId(id);
    setDetailLoading(true);
    try {
      const res = await employeeApi.getPolicyDetail(id);
      setDetailData(res);
    } catch (err) {
      console.error("Failed to load policy detail", err);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setSelectedPolicyId(null);
    setDetailData(null);
  };

  const today = new Date().toISOString().slice(0, 10);

  const filtered = policies.filter((p) => {
    const isExpired = p.status === "EXPIRED" || p.expiry_date < today;
    if (filter === "ACTIVE" && (isExpired || p.status !== "FUNDS_ALLOCATED")) return false;
    if (filter === "EXPIRED" && !isExpired) return false;

    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.policy_name.toLowerCase().includes(q) ||
        p.policy_type.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div
        className="admin-card"
        style={{
          padding: "20px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "16px",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
            My Corporate Policies
          </h1>
        </div>

        {/* Filter Pills */}
        <div style={{ display: "flex", gap: "8px", background: "#f1f5f9", padding: "4px", borderRadius: "8px" }}>
          {(["ALL", "ACTIVE", "EXPIRED"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              style={{
                border: "none",
                padding: "6px 14px",
                borderRadius: "6px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                background: filter === tab ? "#ffffff" : "transparent",
                color: filter === tab ? "#1e1b4b" : "#64748b",
                boxShadow: filter === tab ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                transition: "all 0.15s ease",
              }}
            >
              {tab === "ALL" ? "All Policies" : tab === "ACTIVE" ? "Active" : "Expired / Closed"}
            </button>
          ))}
        </div>
      </div>

      {/* Search Input */}
      <div style={{ position: "relative" }}>
        <input
          type="text"
          placeholder="Search policies by name, category, or ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            width: "100%",
            padding: "10px 14px 10px 38px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#0f172a",
            fontSize: "13.5px",
            outline: "none",
            boxSizing: "border-box",
          }}
        />
        <div style={{ position: "absolute", left: "12px", top: "11px", color: "#94a3b8" }}>
          <SearchIcon size={16} />
        </div>
      </div>

      {/* Policy Grid */}
      {loading ? (
        <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>Loading policies...</div>
      ) : filtered.length === 0 ? (
        <div className="admin-card" style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
          <BookIcon size={32} />
          <div style={{ fontSize: "16px", fontWeight: 600, color: "#1e1b4b", marginTop: "12px" }}>
            No corporate budget policies found.
          </div>
          <div style={{ fontSize: "13px", marginTop: "4px" }}>
            {search ? "No policies match your search query." : "You currently have no policies under this category."}
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))",
            gap: "20px",
          }}
        >
          {filtered.map((pol) => {
            const isExpired = pol.status === "EXPIRED" || pol.expiry_date < today;
            const allocated = Number(pol.emp_allocated_paise || pol.allocated_amount_paise || 0);
            const used = Number(pol.emp_used_paise || pol.used_amount_paise || 0);
            const remaining = Math.max(0, allocated - used);
            const pct = allocated > 0 ? Math.min(100, Math.round((used / allocated) * 100)) : 0;

            return (
              <div
                key={pol.id}
                className="admin-card"
                style={{
                  padding: "20px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  borderRadius: "12px",
                  borderTop: `4px solid ${isExpired ? "#94a3b8" : "#6366f1"}`,
                  boxShadow: "0 2px 8px rgba(0,0,0,0.04)",
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px" }}>
                    <div>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "10px",
                          background: isExpired ? "#f1f5f9" : "#ede9fe",
                          color: isExpired ? "#64748b" : "#7c3aed",
                          textTransform: "uppercase",
                        }}
                      >
                        {pol.policy_type}
                      </span>
                      <h3 style={{ margin: "8px 0 0", fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                        {pol.policy_name}
                      </h3>
                      <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                        ID: {pol.id}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        padding: "3px 8px",
                        borderRadius: "12px",
                        background: isExpired ? "#fee2e2" : "#dcfce7",
                        color: isExpired ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {isExpired ? "EXPIRED" : "ACTIVE"}
                    </span>
                  </div>

                  {pol.description && (
                    <p style={{ fontSize: "12.5px", color: "#64748b", margin: "8px 0 16px", lineHeight: "1.4" }}>
                      {pol.description}
                    </p>
                  )}

                  {/* Financial Breakdown */}
                  <div
                    style={{
                      background: "#f8fafc",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      marginBottom: "14px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px" }}>
                      <span style={{ color: "#64748b" }}>Allocated Amount:</span>
                      <span style={{ fontWeight: 600, color: "#1e1b4b" }}>{formatINR(allocated)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px" }}>
                      <span style={{ color: "#64748b" }}>Used Amount:</span>
                      <span style={{ fontWeight: 600, color: "#e11d48" }}>{formatINR(used)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", borderTop: "1px dashed #cbd5e1", paddingTop: "6px" }}>
                      <span style={{ fontWeight: 600, color: "#065f46" }}>Remaining Balance:</span>
                      <span style={{ fontWeight: 700, color: "#059669" }}>{formatINR(remaining)}</span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div style={{ marginBottom: "14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "#64748b", marginBottom: "4px" }}>
                      <span>Usage</span>
                      <span>{pct}% spent</span>
                    </div>
                    <div style={{ height: "6px", width: "100%", background: "#e2e8f0", borderRadius: "3px", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${pct}%`,
                          background: pct > 85 ? "#ef4444" : pct > 60 ? "#f59e0b" : "#6366f1",
                        }}
                      />
                    </div>
                  </div>

                  {/* Limits and Expiry */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", color: "#64748b" }}>
                    <div>
                      &bull; Per-Tx Limit: <strong>{pol.per_tx_limit_paise > 0 ? formatINR(pol.per_tx_limit_paise) : "No limit"}</strong>
                    </div>
                    <div>
                      &bull; Daily Limit: <strong>{pol.daily_spending_limit_paise > 0 ? formatINR(pol.daily_spending_limit_paise) : "No limit"}</strong>
                    </div>
                    <div>
                      &bull; Validity: <strong>{pol.start_date}</strong> to <strong>{pol.expiry_date}</strong>
                    </div>
                    {pol.allowed_merchants && pol.allowed_merchants.length > 0 && (
                      <div>
                        &bull; Allowed Merchants: <strong>{pol.allowed_merchants.length} registered</strong>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ marginTop: "18px", display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => openPolicyDetail(pol.id)}
                    className="admin-btn admin-btn--outline"
                    style={{ flex: 1, fontSize: "13px", padding: "8px 12px" }}
                  >
                    View Details
                  </button>
                  {!isExpired && remaining > 0 && (
                    <button
                      type="button"
                      onClick={() => onNavigateToScan?.(pol.id)}
                      className="admin-btn admin-btn--primary"
                      style={{ fontSize: "13px", padding: "8px 14px" }}
                    >
                      Scan QR
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Policy Detail Modal */}
      {selectedPolicyId && (
        <div
          className="admin-modal-overlay"
          onClick={closeDetail}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.6)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 999,
            padding: "20px",
          }}
        >
          <div
            className="admin-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: "680px",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "24px",
              borderRadius: "16px",
              position: "relative",
            }}
          >
            <button
              type="button"
              onClick={closeDetail}
              style={{
                position: "absolute",
                right: "16px",
                top: "16px",
                border: "none",
                background: "transparent",
                color: "#64748b",
                cursor: "pointer",
              }}
            >
              <CloseIcon size={20} />
            </button>

            {detailLoading || !detailData ? (
              <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
                Loading policy details...
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                <div>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "10px",
                      background: "#ede9fe",
                      color: "#7c3aed",
                      textTransform: "uppercase",
                    }}
                  >
                    {detailData.policy.policy_type}
                  </span>
                  <h2 style={{ margin: "8px 0 4px", fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
                    {detailData.policy.policy_name}
                  </h2>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Policy ID: {detailData.policy.id} &bull; Allocation Ref: {detailData.policy.allocation_reference || "N/A"}
                  </div>
                  {detailData.policy.description && (
                    <p style={{ fontSize: "13px", color: "#475569", marginTop: "8px" }}>
                      {detailData.policy.description}
                    </p>
                  )}
                </div>

                {/* Allocation Box */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: "12px",
                    background: "#f8fafc",
                    padding: "14px",
                    borderRadius: "10px",
                    textAlign: "center",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "11px", color: "#64748b" }}>Allocated</div>
                    <div style={{ fontSize: "16px", fontWeight: 700, color: "#1e1b4b" }}>
                      {formatINR(Number(detailData.policy.emp_allocated_paise || detailData.policy.allocated_amount_paise || 0))}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "11px", color: "#64748b" }}>Used</div>
                    <div style={{ fontSize: "16px", fontWeight: 700, color: "#e11d48" }}>
                      {formatINR(Number(detailData.policy.emp_used_paise || detailData.policy.used_amount_paise || 0))}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "11px", color: "#065f46" }}>Remaining</div>
                    <div style={{ fontSize: "16px", fontWeight: 700, color: "#059669" }}>
                      {formatINR(
                        Math.max(
                          0,
                          Number(detailData.policy.emp_allocated_paise || detailData.policy.allocated_amount_paise || 0) -
                            Number(detailData.policy.emp_used_paise || detailData.policy.used_amount_paise || 0)
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* Authorized Merchants */}
                <div>
                  <h4 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>
                    Authorized Merchants & Categories ({detailData.merchants.length})
                  </h4>
                  {detailData.merchants.length === 0 ? (
                    <div style={{ fontSize: "12px", color: "#64748b" }}>
                      Open to all registered corporate merchants in {detailData.policy.policy_type} category.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {detailData.merchants.map((m, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "6px",
                            background: "#ecfdf5",
                            border: "1px solid #a7f3d0",
                            fontSize: "12px",
                            color: "#065f46",
                          }}
                        >
                          <strong>{m.merchant_name}</strong> ({m.category}) &bull; Code: {m.merchant_code}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Timeline */}
                <div>
                  <h4 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>
                    Policy Timeline & Approvals
                  </h4>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {detailData.timeline.map((t) => (
                      <div
                        key={t.id}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "10px",
                          fontSize: "12px",
                          padding: "6px 0",
                          borderBottom: "1px solid #f1f5f9",
                        }}
                      >
                        <div style={{ color: "#6366f1", marginTop: "2px" }}>
                          <CheckCircleIcon size={14} />
                        </div>
                        <div style={{ flex: 1 }}>
                          <span style={{ fontWeight: 600, color: "#1e1b4b" }}>{t.event}</span> &bull;{" "}
                          <span style={{ color: "#64748b" }}>{t.comments}</span>
                        </div>
                        <div style={{ color: "#94a3b8", whiteSpace: "nowrap" }}>
                          {new Date(t.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Transactions under policy */}
                <div>
                  <h4 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 700, color: "#1e1b4b" }}>
                    Transactions Under This Policy ({detailData.transactions.length})
                  </h4>
                  {detailData.transactions.length === 0 ? (
                    <div style={{ fontSize: "12px", color: "#64748b" }}>No payments recorded under this policy yet.</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      {detailData.transactions.map((tx) => (
                        <div
                          key={tx.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "12.5px",
                            padding: "8px 10px",
                            background: "#f8fafc",
                            borderRadius: "6px",
                          }}
                        >
                          <div>
                            <span style={{ fontWeight: 600 }}>{tx.merchant_name}</span> &bull;{" "}
                            <span style={{ color: "#64748b" }}>{new Date(tx.created_at).toLocaleDateString()}</span>
                          </div>
                          <div style={{ fontWeight: 700, color: "#e11d48" }}>
                            -{formatINR(tx.amount_paise)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: "10px", display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={closeDetail}
                    className="admin-btn admin-btn--outline"
                    style={{ padding: "8px 18px", fontSize: "13px" }}
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
