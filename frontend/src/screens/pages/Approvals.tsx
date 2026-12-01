import { useCallback, useEffect, useState } from "react";
import BottomNav, { type NavId } from "../../components/BottomNav";
import { fmtDate, inr } from "../../data/subscriptions";
import { APPROVAL_THRESHOLD_PAISE, useLedger } from "../../lib/ledger";
import { fetchPaymentRequests } from "../../lib/auth";
import {
  approveOrgPolicy,
  fetchOrgPolicies,
  fetchOrgPolicyTimeline,
  formatINR,
  rejectOrgPolicy,
  type CorporatePolicy,
} from "../../lib/orgadmin";
import type { PaymentRecord } from "../../lib/ledger";
import { PendingApprovals, STATUS_LABEL, ServiceHeader } from "../services/shared";

interface ViewedPolicyDetail {
  policy: CorporatePolicy;
  employees: any[];
  merchants: any[];
  timeline: any[];
}

export default function Approvals({ onBack, onNavigate }: { onBack: () => void; onNavigate: (id: NavId) => void }) {
  const { payments } = useLedger();
  const [queue, setQueue] = useState<PaymentRecord[]>([]);
  const [policies, setPolicies] = useState<CorporatePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);

  // View Policy modal state
  const [viewingPolicy, setViewingPolicy] = useState<ViewedPolicyDetail | null>(null);
  const [loadingPolicyDetail, setLoadingPolicyDetail] = useState(false);
  const [busyPolicyId, setBusyPolicyId] = useState<string | null>(null);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    const [waitingRes, approvedRes, polRes] = await Promise.allSettled([
      fetchPaymentRequests("waiting_approval"),
      fetchPaymentRequests("approved"),
      fetchOrgPolicies(),
    ]);

    if (waitingRes.status === "fulfilled" && approvedRes.status === "fulfilled") {
      setQueue([...waitingRes.value.records, ...approvedRes.value.records]);
      setError(null);
    } else {
      const err = waitingRes.status === "rejected" ? waitingRes.reason : (approvedRes as PromiseRejectedResult).reason;
      setError((err as Error)?.message || "Could not load payment requests.");
    }

    if (polRes.status === "fulfilled") {
      setPolicies(polRes.value.policies || []);
      setPolicyError(null);
    } else {
      setPolicyError((polRes.reason as Error)?.message || "Could not load corporate policies.");
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const openPolicyDetail = async (pol: CorporatePolicy) => {
    setShowRejectBox(false);
    setRejectReason("");
    setModalError(null);
    setLoadingPolicyDetail(true);
    setViewingPolicy({
      policy: pol,
      employees: (pol as CorporatePolicy & { employees?: any[] }).employees || [],
      merchants: (pol as CorporatePolicy & { merchants?: any[] }).merchants || [],
      timeline: [],
    });
    try {
      const detail = await fetchOrgPolicyTimeline(pol.id);
      setViewingPolicy(detail);
    } catch {
      // Keep basic policy snapshot if timeline endpoint fails
    } finally {
      setLoadingPolicyDetail(false);
    }
  };

  const closePolicyModal = () => {
    if (busyPolicyId) return;
    setViewingPolicy(null);
    setShowRejectBox(false);
    setRejectReason("");
    setModalError(null);
  };

  const handleApprovePolicy = async (pol: CorporatePolicy) => {
    setModalError(null);
    setPolicyError(null);
    setPolicyNotice(null);
    setBusyPolicyId(pol.id);
    try {
      const res = await approveOrgPolicy(pol.id);
      setViewingPolicy(null);
      setPolicyNotice(`Policy "${pol.policy_name}" (${pol.id}) approved & allocated. Ref: ${res.allocationReference}`);
      await reload();
    } catch (e) {
      setModalError((e as Error).message || "Failed to approve policy.");
    } finally {
      setBusyPolicyId(null);
    }
  };

  const handleConfirmRejectPolicy = async (pol: CorporatePolicy) => {
    const reason = rejectReason.trim();
    if (!reason) {
      setModalError("Please enter a reason before rejecting this policy.");
      return;
    }
    setModalError(null);
    setPolicyError(null);
    setPolicyNotice(null);
    setBusyPolicyId(pol.id);
    try {
      await rejectOrgPolicy(pol.id, reason);
      setViewingPolicy(null);
      setShowRejectBox(false);
      setRejectReason("");
      setPolicyNotice(`Policy "${pol.policy_name}" (${pol.id}) rejected.`);
      await reload();
    } catch (e) {
      setModalError((e as Error).message || "Failed to reject policy.");
    } finally {
      setBusyPolicyId(null);
    }
  };

  const pendingPolicies = policies.filter((p) => p.status === "PENDING_FINANCE_APPROVAL");
  const reviewedPolicies = policies.filter((p) => p.status !== "PENDING_FINANCE_APPROVAL" && p.status !== "DRAFT");
  const decided = payments.filter((p) => p.approvalNeeded && p.status !== "waiting_approval").slice(0, 10);

  return (
    <div className="screen screen--subs screen--page">
      <ServiceHeader title="Approval" sub="Review corporate budget policies & payment requests" onBack={onBack} />
      <main className="cat-body subs-body page-body">
        {/* Corporate Budget Policies Waiting for Finance Approval */}
        <h2 className="subs-h">
          Corporate Policy Approvals ({pendingPolicies.length})
        </h2>
        {policyNotice && <p className="callout callout--ok" role="status">{policyNotice}</p>}
        {policyError && <p className="form-error" role="alert">{policyError}</p>}

        {loading ? (
          <p className="cat-empty" role="status">Loading policies…</p>
        ) : pendingPolicies.length === 0 ? (
          <p className="cat-empty">No corporate policies waiting for Finance approval.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
            {pendingPolicies.map((pol) => (
              <div
                key={pol.id}
                style={{
                  background: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: 12,
                  padding: 16,
                  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 15, color: "#1e293b" }}>{pol.policy_name}</strong>
                    <span
                      style={{
                        fontFamily: "monospace",
                        fontSize: 11,
                        fontWeight: 700,
                        background: "#eef2ff",
                        color: "#4338ca",
                        padding: "2px 8px",
                        borderRadius: 6,
                      }}
                    >
                      {pol.id}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        background: "#fef3c7",
                        color: "#92400e",
                        padding: "2px 8px",
                        borderRadius: 10,
                      }}
                    >
                      PENDING FINANCE APPROVAL
                    </span>
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12, color: "#64748b" }}>
                    {pol.employee_count || 0} Employees · {pol.merchant_count || 0} Merchants · Valid {pol.start_date} to {pol.expiry_date} ({pol.validity_option})
                  </div>
                  {pol.submitted_by && (
                    <div style={{ marginTop: 2, fontSize: 11, color: "#64748b" }}>
                      Submitted by {pol.submitted_by}
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>REQUESTED BUDGET</div>
                    <strong style={{ fontSize: 18, color: "#1e293b" }}>{formatINR(pol.requested_amount_paise)}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn btn--primary"
                    style={{ width: "auto", padding: "8px 16px" }}
                    onClick={() => void openPolicyDetail(pol)}
                  >
                    View Policy
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Previously Approved or Rejected Policies */}
        <h2 className="subs-h" style={{ marginTop: 20 }}>
          Reviewed Policies History ({reviewedPolicies.length})
        </h2>
        {reviewedPolicies.length === 0 ? (
          <p className="cat-empty">No approved or rejected policies yet.</p>
        ) : (
          <ul className="subs-list" style={{ marginBottom: 24 }}>
            {reviewedPolicies.map((pol) => {
              const isRejected = pol.status === "REJECTED";
              const isSuspended = pol.status === "SUSPENDED";
              const isApproved = pol.status === "FUNDS_ALLOCATED" || pol.status === "ACTIVE" || pol.status === "APPROVED";
              const badgeBg = isRejected || isSuspended ? "#fee2e2" : isApproved ? "#d1fae5" : "#f1f5f9";
              const badgeColor = isRejected || isSuspended ? "#991b1b" : isApproved ? "#065f46" : "#475569";
              const reasonOrRef = isRejected
                ? `Reason: ${pol.rejection_reason || pol.finance_comments || "Rejected by Finance"}`
                : [
                    pol.allocation_reference ? `Ref: ${pol.allocation_reference}` : null,
                    pol.finance_comments ? `Note: ${pol.finance_comments}` : null,
                  ].filter(Boolean).join(" · ");

              return (
                <li
                  key={pol.id}
                  className="subs-active"
                  style={{ alignItems: "flex-start", cursor: "pointer" }}
                  onClick={() => void openPolicyDetail(pol)}
                >
                  <span className="mark" style={{ background: badgeBg, color: badgeColor }}>
                    {isRejected ? "✕" : "✓"}
                  </span>
                  <div className="subs-active__text">
                    <p className="subs-row__name">
                      {pol.policy_name}{" "}
                      <span style={{ fontFamily: "monospace", fontSize: 11, color: "#4f46e5" }}>({pol.id})</span>
                    </p>
                    <p className="subs-row__sub">
                      {pol.reviewed_by ? `Reviewed by ${pol.reviewed_by}` : "Reviewed"}
                      {pol.reviewed_at ? ` · ${fmtDate(pol.reviewed_at)}` : ""}
                      {" · "}Valid {pol.start_date} to {pol.expiry_date}
                    </p>
                    {reasonOrRef && (
                      <p style={{ margin: "4px 0 0", fontSize: 12, color: isRejected ? "#b91c1c" : "#475569" }}>
                        {reasonOrRef}
                      </p>
                    )}
                  </div>
                  <div className="recent__right">
                    <strong>{formatINR(pol.allocated_amount_paise || pol.requested_amount_paise)}</strong>
                    <span
                      className="pill"
                      style={{ background: badgeBg, color: badgeColor, fontWeight: 700 }}
                    >
                      {isApproved ? "Approved" : pol.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Payment Approvals */}
        <h2 className="subs-h" style={{ marginTop: 20 }}>Payment Approvals</h2>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="cat-empty" role="status">Loading approval queue…</p> : queue.length === 0 ? (
          <p className="cat-empty">Nothing is waiting for approval.</p>
        ) : (
          <PendingApprovals payments={queue} onChanged={(updated) => {
            setQueue((current) => updated.status === "waiting_approval" || updated.status === "approved"
              ? [updated, ...current.filter((p) => p.id !== updated.id)]
              : current.filter((p) => p.id !== updated.id));
          }} />
        )}
        <p className="subs-note">Company approval rules determine which payments need approval (default threshold: {inr(APPROVAL_THRESHOLD_PAISE)}).</p>
        {decided.length > 0 && (
          <>
            <h2 className="subs-h">Recently decided payments</h2>
            <ul className="subs-list">
              {decided.map((p) => (
                <li key={p.id} className="subs-active">
                  <span className="mark">{p.payeeMark}</span>
                  <div className="subs-active__text">
                    <p className="subs-row__name">{p.payeeName}</p>
                    <p className="subs-row__sub">{p.title} · {fmtDate(p.updatedAt)}</p>
                  </div>
                  <div className="recent__right">
                    <strong>{inr(p.totalPaise)}</strong>
                    <span className={`pill pill--${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      {/* Policy Detail Modal */}
      {viewingPolicy && (
        <div
          onClick={closePolicyModal}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 1000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: 16,
              maxWidth: 640,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: 24,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.25)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: "#1e293b" }}>{viewingPolicy.policy.policy_name}</h2>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>
                  Policy ID: <strong style={{ fontFamily: "monospace", color: "#4f46e5" }}>{viewingPolicy.policy.id}</strong> · {viewingPolicy.policy.policy_type}
                </p>
              </div>
              <button
                type="button"
                className="btn btn--outline"
                style={{ width: "auto", padding: "4px 10px" }}
                onClick={closePolicyModal}
              >
                ✕
              </button>
            </div>

            {viewingPolicy.policy.description && (
              <p style={{ margin: "12px 0 0", fontSize: 13, color: "#334155", background: "#f8fafc", padding: 10, borderRadius: 8 }}>
                {viewingPolicy.policy.description}
              </p>
            )}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: 12,
                marginTop: 16,
                padding: 14,
                background: "#f8fafc",
                borderRadius: 10,
                border: "1px solid #e2e8f0",
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>REQUESTED BUDGET</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#1e293b", marginTop: 2 }}>
                  {formatINR(viewingPolicy.policy.requested_amount_paise)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>VALIDITY WINDOW</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "#1e293b", marginTop: 2 }}>
                  {viewingPolicy.policy.start_date} to {viewingPolicy.policy.expiry_date}
                </div>
                <div style={{ fontSize: 11, color: "#4f46e5" }}>({viewingPolicy.policy.validity_option})</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>STATUS</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#1e293b", marginTop: 2 }}>
                  {viewingPolicy.policy.status.replace(/_/g, " ")}
                </div>
              </div>
              {viewingPolicy.policy.submitted_by && (
                <div>
                  <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>SUBMITTED BY</div>
                  <div style={{ fontSize: 12, color: "#334155", marginTop: 2 }}>{viewingPolicy.policy.submitted_by}</div>
                </div>
              )}
            </div>

            {loadingPolicyDetail ? (
              <p style={{ fontSize: 12, color: "#64748b", marginTop: 14 }}>Loading policy details…</p>
            ) : (
              <>
                <div style={{ marginTop: 16 }}>
                  <h4 style={{ margin: "0 0 8px", fontSize: 13, color: "#1e293b" }}>
                    Eligible Employees ({viewingPolicy.employees.length || viewingPolicy.policy.employee_count || 0})
                  </h4>
                  {viewingPolicy.employees.length === 0 ? (
                    <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>Company-wide corporate allowance pool</p>
                  ) : (
                    <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, maxHeight: 140, overflowY: "auto" }}>
                      {viewingPolicy.employees.map((emp, idx) => (
                        <div
                          key={emp.id || idx}
                          style={{
                            padding: "8px 12px",
                            borderBottom: idx < viewingPolicy.employees.length - 1 ? "1px solid #f1f5f9" : "none",
                            fontSize: 12,
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span>
                            <strong>{emp.name}</strong> {emp.employee_id ? `(${emp.employee_id})` : ""}
                          </span>
                          <span style={{ color: "#64748b" }}>
                            {emp.department_name || emp.email || ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: 14 }}>
                  <h4 style={{ margin: "0 0 8px", fontSize: 13, color: "#1e293b" }}>
                    Permitted Vendors / Merchants ({viewingPolicy.merchants.length || viewingPolicy.policy.merchant_count || 0})
                  </h4>
                  {viewingPolicy.merchants.length === 0 ? (
                    <p style={{ fontSize: 12, color: "#64748b", margin: 0 }}>All verified standard merchant terminals</p>
                  ) : (
                    <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, maxHeight: 140, overflowY: "auto" }}>
                      {viewingPolicy.merchants.map((m, idx) => (
                        <div
                          key={m.id || m.merchant_code || idx}
                          style={{
                            padding: "8px 12px",
                            borderBottom: idx < viewingPolicy.merchants.length - 1 ? "1px solid #f1f5f9" : "none",
                            fontSize: 12,
                            display: "flex",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span>
                            <strong>{m.merchant_name || m.name}</strong>{" "}
                            <span style={{ fontFamily: "monospace", color: "#4f46e5" }}>({m.merchant_code})</span>
                          </span>
                          <span style={{ color: "#64748b" }}>{m.category || "Merchant"}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {viewingPolicy.policy.status === "REJECTED" && (
              <div style={{ marginTop: 14, padding: 10, borderRadius: 8, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 12, color: "#991b1b" }}>
                <strong>Rejection Reason:</strong>{" "}
                {viewingPolicy.policy.rejection_reason || viewingPolicy.policy.finance_comments || "Rejected by Finance"}
              </div>
            )}

            {modalError && <p className="form-error" role="alert" style={{ marginTop: 12 }}>{modalError}</p>}

            {/* Action footer */}
            {viewingPolicy.policy.status === "PENDING_FINANCE_APPROVAL" ? (
              showRejectBox ? (
                <div
                  style={{
                    marginTop: 16,
                    padding: 12,
                    borderRadius: 10,
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                  }}
                >
                  <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#991b1b", marginBottom: 6 }}>
                    Rejection Reason (required) *
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Enter why this policy is being rejected…"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    disabled={busyPolicyId === viewingPolicy.policy.id}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "1px solid #fca5a5",
                      fontSize: 13,
                      boxSizing: "border-box",
                    }}
                  />
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ width: "auto", padding: "8px 14px" }}
                      disabled={busyPolicyId === viewingPolicy.policy.id}
                      onClick={() => {
                        setShowRejectBox(false);
                        setRejectReason("");
                        setModalError(null);
                      }}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={{ width: "auto", padding: "8px 16px", background: "#dc2626", color: "#ffffff" }}
                      disabled={busyPolicyId === viewingPolicy.policy.id}
                      onClick={() => void handleConfirmRejectPolicy(viewingPolicy.policy)}
                    >
                      {busyPolicyId === viewingPolicy.policy.id ? "Rejecting…" : "Confirm Reject"}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20, borderTop: "1px solid #e2e8f0", paddingTop: 16 }}>
                  <button
                    type="button"
                    className="btn btn--outline"
                    style={{ width: "auto", padding: "9px 18px", color: "#b91c1c", borderColor: "#fecaca" }}
                    disabled={busyPolicyId === viewingPolicy.policy.id}
                    onClick={() => {
                      setModalError(null);
                      setShowRejectBox(true);
                    }}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    style={{ width: "auto", padding: "9px 20px" }}
                    disabled={busyPolicyId === viewingPolicy.policy.id}
                    onClick={() => void handleApprovePolicy(viewingPolicy.policy)}
                  >
                    {busyPolicyId === viewingPolicy.policy.id ? "Approving…" : "Approve & Allocate"}
                  </button>
                </div>
              )
            ) : (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
                <button
                  type="button"
                  className="btn btn--outline"
                  style={{ width: "auto", padding: "8px 18px" }}
                  onClick={closePolicyModal}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <BottomNav active="approval" onNavigate={onNavigate} />
    </div>
  );
}
