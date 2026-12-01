import { useCallback, useEffect, useState } from "react";
import { ChevronRightIcon, ShieldSmallIcon, WalletIcon } from "../../components/Icons";
import { inr } from "../../data/subscriptions";
import { markOf } from "../../data/services";
import { paymentsFor, useLedger } from "../../lib/ledger";
import { employees as employeeStore } from "../../lib/stores";
import {
  createPayrollRun,
  executePayrollRun,
  fetchPayrollConfig,
  fetchPayrollEmployees,
  fetchPayrollRun,
  fetchPayrollRuns,
  fetchPayoutHistory,
  previewPayroll,
  registerPayrollBeneficiary,
  syncPayrollRun,
  type PayrollConfig,
  type PayrollEmployee,
  type PayrollItem,
  type PayrollRun,
  type PayoutEvent,
} from "../../lib/payroll";
import { EmployeeForm } from "./Employees";
import EmployeeUpload from "./EmployeeUpload";
import { PendingApprovals, RecentPayments, ServiceHeader, monthKey, monthName } from "./shared";

type Mode = "menu" | "payroll" | "agency";
type PayrollTab = "select" | "review" | "run_detail" | "history";

interface Props {
  initialMode?: Mode;
  onExit: () => void;
}

const STATUS_STYLE: Record<string, { bg: string; color: string; label: string }> = {
  pending: { bg: "#f1f5f9", color: "#475569", label: "Pending" },
  initiating: { bg: "#e0e7ff", color: "#3730a3", label: "Initiating" },
  queued: { bg: "#fef3c7", color: "#92400e", label: "Queued" },
  processing: { bg: "#dbeafe", color: "#1e40af", label: "Processing" },
  processed: { bg: "#d1fae5", color: "#065f46", label: "Processed" },
  failed: { bg: "#fee2e2", color: "#991b1b", label: "Failed" },
  reversed: { bg: "#fae8ff", color: "#86198f", label: "Reversed" },
  uncertain: { bg: "#ffedd5", color: "#9a3412", label: "Uncertain · Verify" },
  draft: { bg: "#f1f5f9", color: "#475569", label: "Draft" },
  partial: { bg: "#fef3c7", color: "#92400e", label: "Partial" },
};

function StatusBadge({ status }: { status: string }) {
  const key = String(status || "pending").toLowerCase();
  const s = STATUS_STYLE[key] || { bg: "#f1f5f9", color: "#334155", label: status };
  return (
    <span
      style={{
        display: "inline-block",
        background: s.bg,
        color: s.color,
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 700,
        textTransform: "capitalize",
        whiteSpace: "nowrap",
      }}
    >
      {s.label}
    </span>
  );
}

/**
 * Security / Salary combines employee payroll records with the separate security-agency vendor flow.
 */
export default function SecurityFlow({ initialMode = "menu", onExit }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const ledger = useLedger();
  const mine = paymentsFor(ledger, "security");

  if (mode === "agency") {
    return (
      <div className="screen screen--subs">
        <ServiceHeader title="Security agency" sub="Vendor payments stay in the existing vendor portal" onBack={() => setMode("menu")} />
        <main className="cat-body subs-body">
          <p className="verify__sub">Agency invoices and vendor transfers are managed in the existing vendor portal.</p>
        </main>
      </div>
    );
  }
  if (mode === "payroll") return <Payroll onExit={() => (initialMode === "payroll" ? onExit() : setMode("menu"))} />;

  return (
    <div className="screen screen--subs">
      <ServiceHeader title="Security / Salary" sub="Manage payroll records or security vendors" onBack={onExit} />
      <main className="cat-body subs-body">
        <PendingApprovals payments={mine} />
        <h2 className="subs-h">What would you like to manage?</h2>
        <ul className="subs-list">
          <li>
            <button type="button" className="subs-row" onClick={() => setMode("payroll")}>
              <span className="mark"><WalletIcon size={22} /></span>
              <span className="subs-row__text">
                <span className="subs-row__name">Salary payroll</span>
                <span className="subs-row__sub">Register beneficiaries & execute RazorpayX test payouts</span>
              </span>
              <ChevronRightIcon size={18} className="subs-row__chev" />
            </button>
          </li>
          <li>
            <button type="button" className="subs-row" onClick={() => setMode("agency")}>
              <span className="mark"><ShieldSmallIcon size={22} /></span>
              <span className="subs-row__text">
                <span className="subs-row__name">Security agency</span>
                <span className="subs-row__sub">Vendor transfer against the agency invoice</span>
              </span>
              <ChevronRightIcon size={18} className="subs-row__chev" />
            </button>
          </li>
        </ul>
        <RecentPayments payments={mine} />
      </main>
    </div>
  );
}

function Payroll({ onExit }: { onExit: () => void }) {
  const month = monthKey();
  const legacyStoreEmployees = employeeStore.use();
  const legacyOnly = legacyStoreEmployees.filter((employee) => !employee.designation || !employee.accountNumber);

  const [tab, setTab] = useState<PayrollTab>("select");
  const [config, setConfig] = useState<PayrollConfig | null>(null);
  const [dbEmployees, setDbEmployees] = useState<PayrollEmployee[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [historyItems, setHistoryItems] = useState<PayrollItem[]>([]);
  const [historyEvents, setHistoryEvents] = useState<PayoutEvent[]>([]);
  const [historyFilter, setHistoryFilter] = useState<string>("all");

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [payoutMode, setPayoutMode] = useState<"IMPS" | "NEFT">("IMPS");
  const [registeringId, setRegisteringId] = useState<number | null>(null);

  const [reviewPreview, setReviewPreview] = useState<{
    employee_count: number;
    total_amount_paise: number;
    unregistered_count: number;
    ready_for_payout: boolean;
    employees: PayrollEmployee[];
  } | null>(null);
  const [autoRegisterMissing, setAutoRegisterMissing] = useState(true);
  const [executing, setExecuting] = useState(false);

  const [activeRun, setActiveRun] = useState<PayrollRun | null>(null);
  const [activeItems, setActiveItems] = useState<PayrollItem[]>([]);
  const [activeEvents, setActiveEvents] = useState<PayoutEvent[]>([]);
  const [syncing, setSyncing] = useState(false);

  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadEmployeesAndConfig = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cfgRes, empRes] = await Promise.all([fetchPayrollConfig(), fetchPayrollEmployees()]);
      setConfig(cfgRes);
      setDbEmployees(empRes.employees);
      const eligibleIds = empRes.employees
        .filter((e) => e.id !== null && e.salary_paise > 0)
        .map((e) => e.id as number);
      setSelectedIds(new Set(eligibleIds));
    } catch (err) {
      setErrorMsg((err as Error).message || "Failed to load payroll data");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (status = historyFilter) => {
    try {
      const [runsRes, histRes] = await Promise.all([fetchPayrollRuns(), fetchPayoutHistory(status)]);
      setRuns(runsRes.runs);
      setHistoryItems(histRes.items);
      setHistoryEvents(histRes.events);
    } catch (err) {
      setErrorMsg((err as Error).message || "Failed to load payout history");
    }
  }, [historyFilter]);

  useEffect(() => {
    void loadEmployeesAndConfig();
  }, [loadEmployeesAndConfig]);

  useEffect(() => {
    if (tab === "history") {
      void loadHistory(historyFilter);
    }
  }, [tab, historyFilter, loadHistory]);

  const removeLegacyEmployee = async (id: string) => {
    const employee = legacyStoreEmployees.find((entry) => entry.id === id);
    if (!employee || !window.confirm(`Remove legacy employee record for ${employee.name}?`)) return;
    setErrorMsg(null);
    try {
      await employeeStore.remove(id);
      await loadEmployeesAndConfig();
    } catch (error) {
      setErrorMsg((error as Error).message);
    }
  };

  const handleRegisterBeneficiary = async (emp: PayrollEmployee) => {
    if (!emp.id) return;
    setRegisteringId(emp.id);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await registerPayrollBeneficiary(emp.id);
      setActionMsg(`Registered ${res.employee.full_name} (${res.employee.razorpay_fund_account_id}) in Test Mode.`);
      await loadEmployeesAndConfig();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setRegisteringId(null);
    }
  };

  const eligibleEmployees = dbEmployees.filter((e) => e.id !== null && e.salary_paise > 0);
  const chosenEmployees = eligibleEmployees.filter((e) => e.id !== null && selectedIds.has(e.id));
  const totalSelectedPaise = chosenEmployees.reduce((sum, e) => sum + e.salary_paise, 0);

  const openReview = async () => {
    if (chosenEmployees.length === 0) return;
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const ids = chosenEmployees.map((e) => e.id as number);
      const prev = await previewPayroll(ids);
      setReviewPreview(prev);
      setTab("review");
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const confirmAndExecute = async () => {
    if (!reviewPreview) return;
    setExecuting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const ids = reviewPreview.employees.map((e) => e.id as number);
      const created = await createPayrollRun({
        employeeIds: ids,
        payrollMonth: month,
        payoutMode,
        notes: `Salary Payroll ${monthName(month)} (TEST MODE)`,
      });
      const executed = await executePayrollRun(created.run.id, autoRegisterMissing);
      setActiveRun(executed.run);
      setActiveItems(executed.items);
      const detail = await fetchPayrollRun(created.run.id);
      setActiveEvents(detail.events);
      setTab("run_detail");
      await loadEmployeesAndConfig();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setExecuting(false);
    }
  };

  const refreshRunStatus = async (runId: number) => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = await syncPayrollRun(runId);
      setActiveRun(res.run);
      setActiveItems(res.items);
      const detail = await fetchPayrollRun(runId);
      setActiveEvents(detail.events);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const openRunDetail = async (runId: number) => {
    setErrorMsg(null);
    try {
      const detail = await fetchPayrollRun(runId);
      setActiveRun(detail.run);
      setActiveItems(detail.items);
      setActiveEvents(detail.events);
      setTab("run_detail");
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  if (adding) {
    return (
      <EmployeeForm
        onClose={() => {
          setAdding(false);
          void loadEmployeesAndConfig();
        }}
      />
    );
  }
  if (uploading) {
    return (
      <EmployeeUpload
        onClose={() => {
          setUploading(false);
          void loadEmployeesAndConfig();
        }}
      />
    );
  }

  return (
    <div className={`screen screen--subs ${tab === "select" ? "screen--has-bar" : ""}`}>
      <ServiceHeader
        title="Salary payroll"
        sub={`${monthName(month)} · RazorpayX TEST MODE`}
        onBack={() => {
          if (tab === "review") setTab("select");
          else if (tab === "run_detail") setTab("history");
          else onExit();
        }}
      />
      <main className="cat-body subs-body">
        <div
          className="callout"
          role="status"
          style={{ background: "#fef3c7", borderColor: "#f59e0b", color: "#78350f" }}
        >
          <div>
            <strong>🧪 TEST MODE ONLY — RazorpayX Test Payouts</strong>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              Live payments are disabled.{" "}
              {config
                ? config.accountNumberConfigured
                  ? "RazorpayX test source account & API configured."
                  : "Contacts & Fund Accounts register live on RazorpayX Test API. Add RAZORPAYX_ACCOUNT_NUMBER in .env to dispatch /v1/payouts."
                : "Checking RazorpayX Test configuration…"}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          <button
            type="button"
            className={tab === "select" || tab === "review" ? "btn btn--primary" : "btn btn--outline"}
            onClick={() => setTab("select")}
          >
            Run Payroll
          </button>
          <button
            type="button"
            className={tab === "history" || tab === "run_detail" ? "btn btn--primary" : "btn btn--outline"}
            onClick={() => setTab("history")}
          >
            Payout Status & History
          </button>
        </div>

        {errorMsg && <p className="callout callout--warn" role="alert">{errorMsg}</p>}
        {actionMsg && <p className="callout" role="status">{actionMsg}</p>}

        {tab === "select" && (
          <>
            <div className="payroll-head">
              <h2 className="subs-h" style={{ margin: 0 }}>Employees</h2>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <label style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span>Mode:</span>
                  <select
                    value={payoutMode}
                    onChange={(e) => setPayoutMode(e.target.value as "IMPS" | "NEFT")}
                    style={{ padding: "3px 6px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 12 }}
                  >
                    <option value="IMPS">IMPS</option>
                    <option value="NEFT">NEFT</option>
                  </select>
                </label>
                {eligibleEmployees.length > 0 && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.size === eligibleEmployees.length
                          ? new Set()
                          : new Set(eligibleEmployees.map((e) => e.id as number))
                      )
                    }
                  >
                    {selectedIds.size === eligibleEmployees.length ? "Clear all" : "Select all"}
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <p className="cat-empty">Loading employees from SQLite…</p>
            ) : (
              <ul className="subs-list">
                {dbEmployees.map((e) => {
                  const key = `${e.id ?? "u"}_${e.email}`;
                  if (e.id === null || e.registration_status === "needs_bank_details") {
                    return (
                      <li key={key}>
                        <div className="subs-row">
                          <span className="mark">{markOf(e.full_name)}</span>
                          <span className="subs-row__text">
                            <span className="subs-row__name">{e.full_name}</span>
                            <span className="subs-row__sub">
                              {e.department || "General"} · {e.designation} · Add bank details in Org Admin or Add Employee
                            </span>
                          </span>
                          <StatusBadge status="pending" />
                        </div>
                      </li>
                    );
                  }

                  const empIdNum = e.id as number;
                  const checked = selectedIds.has(empIdNum);
                  const isReg = e.registration_status === "registered" && !!e.razorpay_fund_account_id;

                  return (
                    <li key={key}>
                      <div className={`subs-row emp-row ${checked ? "emp-row--on" : ""}`}>
                        <label style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={e.salary_paise <= 0}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (checked) next.delete(empIdNum);
                              else next.add(empIdNum);
                              setSelectedIds(next);
                            }}
                          />
                          <span className="mark">{markOf(e.full_name)}</span>
                          <span className="subs-row__text">
                            <span className="subs-row__name">
                              {e.full_name}{" "}
                              <span style={{ fontSize: 11, fontWeight: 600, color: isReg ? "#065f46" : "#92400e" }}>
                                {isReg ? "· RazorpayX Ready" : "· Unregistered"}
                              </span>
                            </span>
                            <span className="subs-row__sub">
                              {e.department || "General"} · {e.designation} · {e.account_number_masked} ({e.ifsc_code})
                            </span>
                            {e.razorpay_fund_account_id && (
                              <span className="subs-row__sub" style={{ fontFamily: "monospace", fontSize: 11 }}>
                                Contact: {e.razorpay_contact_id} · FA: {e.razorpay_fund_account_id}
                              </span>
                            )}
                          </span>
                        </label>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                          <strong>{e.salary_paise > 0 ? inr(e.salary_paise) : "No grade"}</strong>
                          {!isReg && (
                            <button
                              type="button"
                              className="link-btn"
                              disabled={registeringId === empIdNum}
                              onClick={() => void handleRegisterBeneficiary(e)}
                            >
                              {registeringId === empIdNum ? "Registering…" : "Register Beneficiary"}
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}

                {legacyOnly.map((e) => (
                  <li key={e.id}>
                    <div className="subs-row">
                      <span className="mark">{markOf(e.name)}</span>
                      <span className="subs-row__text">
                        <span className="subs-row__name">{e.name}</span>
                        <span className="subs-row__sub">Legacy employee · re-enter designation and bank details</span>
                      </span>
                      <button type="button" className="link-btn" onClick={() => void removeLegacyEmployee(e.id)}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {!loading && eligibleEmployees.length === 0 && (
              <p className="cat-empty">No complete employee records yet. Add an employee or upload an Excel sheet.</p>
            )}

            <div className="prof-actions">
              <button type="button" className="btn btn--outline" onClick={() => setAdding(true)}>+ Add an employee</button>
              <button type="button" className="btn btn--outline" onClick={() => setUploading(true)}>Upload Excel sheet</button>
            </div>
            <p className="subs-note">
              Salaries are calculated server-side from designation grades. Bank account numbers are AES-256 encrypted and masked in all responses.
            </p>
          </>
        )}

        {tab === "review" && reviewPreview && (
          <div>
            <h2 className="subs-h">Review & Confirm Payroll ({monthName(month)})</h2>
            <div className="callout" style={{ marginBottom: 12 }}>
              <div>
                <strong>{reviewPreview.employee_count} employees</strong> · Mode: <strong>{payoutMode}</strong> · Currency: <strong>INR</strong> · Environment: <strong>TEST MODE</strong>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>Total Gross Payout: {inr(reviewPreview.total_amount_paise)}</div>
              </div>
            </div>

            {reviewPreview.unregistered_count > 0 && (
              <label className="subs-row" style={{ marginBottom: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={autoRegisterMissing}
                  onChange={(e) => setAutoRegisterMissing(e.target.checked)}
                />
                <span className="subs-row__text">
                  <span className="subs-row__name">Auto-register {reviewPreview.unregistered_count} unregistered beneficiary(ies) before payout</span>
                  <span className="subs-row__sub">Creates RazorpayX Contact + Bank Fund Account in Test Mode</span>
                </span>
              </label>
            )}

            <ul className="subs-list" style={{ marginBottom: 14 }}>
              {reviewPreview.employees.map((e) => (
                <li key={e.id ?? e.email}>
                  <div className="subs-row">
                    <span className="mark">{markOf(e.full_name)}</span>
                    <span className="subs-row__text">
                      <span className="subs-row__name">{e.full_name} · {e.designation}</span>
                      <span className="subs-row__sub">
                        {e.account_number_masked} · {e.ifsc_code} ·{" "}
                        {e.razorpay_fund_account_id ? e.razorpay_fund_account_id : "Pending RazorpayX FA"}
                      </span>
                    </span>
                    <strong>{inr(e.salary_paise)}</strong>
                  </div>
                </li>
              ))}
            </ul>

            <p className="subs-note" style={{ marginBottom: 12 }}>
              Unique idempotency keys are generated per employee. Payouts stay in their actual Razorpay status (queued/processing/failed) and are never marked processed until Razorpay confirms.
            </p>

            <div className="prof-actions">
              <button type="button" className="btn btn--outline" disabled={executing} onClick={() => setTab("select")}>
                ← Back
              </button>
              <button type="button" className="btn btn--primary" disabled={executing} onClick={() => void confirmAndExecute()}>
                {executing ? "Creating run & initiating TEST payouts…" : "Confirm & Execute Test Payouts"}
              </button>
            </div>
          </div>
        )}

        {tab === "run_detail" && activeRun && (
          <div>
            <div className="payroll-head" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="subs-h" style={{ margin: 0 }}>{activeRun.run_code}</h2>
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  {activeRun.payroll_month} · {activeRun.payout_mode} · {activeRun.employee_count} employees · {inr(activeRun.total_amount_paise)} ·{" "}
                  <strong>TEST MODE</strong>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <StatusBadge status={activeRun.status} />
                <button type="button" className="btn btn--outline" disabled={syncing} onClick={() => void refreshRunStatus(activeRun.id)}>
                  {syncing ? "Syncing…" : "Refresh Status"}
                </button>
              </div>
            </div>

            <ul className="subs-list" style={{ marginBottom: 14 }}>
              {activeItems.map((item) => (
                <li key={item.id}>
                  <div className="subs-row" style={{ alignItems: "flex-start" }}>
                    <span className="mark">{markOf(item.employee_name)}</span>
                    <span className="subs-row__text">
                      <span className="subs-row__name">
                        {item.employee_name} <StatusBadge status={item.status} />
                      </span>
                      <span className="subs-row__sub">
                        {item.designation} · {item.account_number_masked} ({item.ifsc_code})
                      </span>
                      <span className="subs-row__sub" style={{ fontFamily: "monospace", fontSize: 11 }}>
                        Payout ID: {item.razorpay_payout_id || "—"} {item.utr ? `· UTR: ${item.utr}` : ""}
                      </span>
                      <span className="subs-row__sub" style={{ fontFamily: "monospace", fontSize: 11 }}>
                        Idempotency: {item.idempotency_key}
                      </span>
                      {item.failure_reason && (
                        <span className="subs-row__sub" style={{ color: "#b91c1c" }}>
                          Note: {item.failure_reason}
                        </span>
                      )}
                    </span>
                    <strong>{inr(item.salary_paise)}</strong>
                  </div>
                </li>
              ))}
            </ul>

            {activeEvents.length > 0 && (
              <>
                <h3 className="subs-h">Payout Event Timeline</h3>
                <ul className="subs-list">
                  {activeEvents.map((ev) => (
                    <li key={ev.id}>
                      <div className="subs-row">
                        <span className="subs-row__text">
                          <span className="subs-row__name">{ev.event_type}</span>
                          <span className="subs-row__sub">
                            {ev.razorpay_payout_id || "Run event"} · {ev.created_at}
                            {ev.signature_verified ? " · Webhook HMAC verified" : ""}
                          </span>
                        </span>
                        {ev.status && <StatusBadge status={ev.status} />}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {tab === "history" && (
          <div>
            <h2 className="subs-h">Payroll Runs ({runs.length})</h2>
            {runs.length === 0 ? (
              <p className="cat-empty">No payroll runs yet.</p>
            ) : (
              <ul className="subs-list" style={{ marginBottom: 18 }}>
                {runs.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="subs-row" onClick={() => void openRunDetail(r.id)}>
                      <span className="subs-row__text">
                        <span className="subs-row__name">
                          {r.run_code} · <StatusBadge status={r.status} />
                        </span>
                        <span className="subs-row__sub">
                          {r.payroll_month} · {r.employee_count} employees · {r.payout_mode} · TEST MODE
                        </span>
                      </span>
                      <strong>{inr(r.total_amount_paise)}</strong>
                      <ChevronRightIcon size={18} className="subs-row__chev" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="payroll-head">
              <h2 className="subs-h" style={{ margin: 0 }}>Individual Payout History</h2>
              <select
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 12 }}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="queued">Queued</option>
                <option value="processing">Processing</option>
                <option value="processed">Processed</option>
                <option value="failed">Failed</option>
                <option value="reversed">Reversed</option>
                <option value="uncertain">Uncertain</option>
              </select>
            </div>

            {historyItems.length === 0 ? (
              <p className="cat-empty">No individual payout records matching this filter.</p>
            ) : (
              <ul className="subs-list" style={{ marginBottom: 16 }}>
                {historyItems.map((it) => (
                  <li key={it.id}>
                    <div className="subs-row" style={{ alignItems: "flex-start" }}>
                      <span className="subs-row__text">
                        <span className="subs-row__name">
                          {it.employee_name} <StatusBadge status={it.status} />
                        </span>
                        <span className="subs-row__sub">
                          {it.run_code} · {it.account_number_masked} ({it.ifsc_code})
                        </span>
                        <span className="subs-row__sub" style={{ fontFamily: "monospace", fontSize: 11 }}>
                          Payout ID: {it.razorpay_payout_id || "—"} {it.utr ? `· UTR: ${it.utr}` : ""}
                        </span>
                        {it.failure_reason && (
                          <span className="subs-row__sub" style={{ color: "#b91c1c" }}>{it.failure_reason}</span>
                        )}
                      </span>
                      <strong>{inr(it.salary_paise)}</strong>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {historyEvents.length > 0 && (
              <>
                <h3 className="subs-h">Recent Webhook & API Events</h3>
                <ul className="subs-list">
                  {historyEvents.slice(0, 15).map((ev) => (
                    <li key={ev.id}>
                      <div className="subs-row">
                        <span className="subs-row__text">
                          <span className="subs-row__name">{ev.event_type}</span>
                          <span className="subs-row__sub">
                            {ev.razorpay_payout_id || "Run event"} · {ev.created_at}
                            {ev.signature_verified ? " · HMAC Verified" : ""}
                          </span>
                        </span>
                        {ev.status && <StatusBadge status={ev.status} />}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </main>

      {tab === "select" && (
        <div className="pay-bar">
          <div className="pay-bar__total">
            <span>{chosenEmployees.length} employees · gross payroll (TEST)</span>
            <strong>{inr(totalSelectedPaise)}</strong>
          </div>
          <button
            type="button"
            className="btn btn--primary pay-bar__btn"
            disabled={chosenEmployees.length === 0}
            onClick={() => void openReview()}
          >
            Review payroll →
          </button>
        </div>
      )}
    </div>
  );
}
