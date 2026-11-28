import { useState } from "react";
import { fmtDate, inr } from "../../data/subscriptions";
import { markOf } from "../../data/services";
import { BUDGET_SERVICES, setBudget, spentInMonth, useLedger, type PaymentRequest } from "../../lib/ledger";
import { employees } from "../../lib/stores";
import { EmployeeForm } from "./Employees";
import ExpenseCharts from "./ExpenseCharts";
import { PaymentStep } from "./PayScreen";
import { Field, PendingApprovals, SelectField, ServiceHeader, STATUS_LABEL, rupeesToPaise } from "./shared";

type Tab = "overview" | "allowances" | "reports";

interface Props {
  onExit: () => void;
  /** Which tab to open first. */
  initialTab?: Tab | "ledger";
}

/** Budgets & Expenses - real spend from your Razorpay payments, with optional monthly budgets per service. */
export default function BudgetScreen({ onExit, initialTab = "overview" }: Props) {
  const ledger = useLedger();
  const isReports = initialTab === "reports";
  const [tab, setTab] = useState<Tab>(initialTab === "allowances" ? "allowances" : "overview");
  const [request, setRequest] = useState<PaymentRequest | null>(null);

  if (request) {
    return (
      <PaymentStep request={request} onBack={() => setRequest(null)} onFinish={() => setRequest(null)} doneLabel="Back to Budgets" />
    );
  }

  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const spent = spentInMonth(ledger, now);
  const spentPrev = spentInMonth(ledger, prev);

  return (
    <div className="screen screen--subs">
      <ServiceHeader
        title={isReports ? "Financial Reports" : "Budgets & Expenses"}
        sub={isReports ? "Spend analytics & monthly trends from Razorpay" : "Spend from your Razorpay payments"}
        onBack={onExit}
      >
        <div className="cat-search-wrap">
          <div className="seg seg--header" role="tablist" aria-label="Budget sections">
            {(["overview", "allowances"] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`seg__btn ${tab === t ? "seg__btn--on" : ""}`} onClick={() => setTab(t)}>
                {t === "overview" ? (isReports ? "Charts & Analytics" : "Overview") : "Allowances"}
              </button>
            ))}
          </div>
        </div>
      </ServiceHeader>

      <main className="cat-body subs-body">
        {tab === "overview" && (
          <>
            <section className="wallet-card" aria-label="Spend this month">
              <p className="wallet-card__label">Spent this month</p>
              <p className="wallet-card__amt">{inr(spent)}</p>
              <div className="wallet-card__split">
                <div><span>Last month</span><strong>{inr(spentPrev)}</strong></div>
                <div><span>Payments this month</span><strong>{ledger.payments.filter((p) => p.status === "success" && new Date(p.updatedAt).getMonth() === now.getMonth()).length}</strong></div>
              </div>
            </section>

            <ExpenseCharts payments={ledger.payments} />

            <PendingApprovals payments={ledger.payments} />

            <h2 className="subs-h">By service</h2>
            <ul className="subs-list">
              {BUDGET_SERVICES.map((s) => <BudgetRow key={s.id} id={s.id} label={s.label} />)}
            </ul>
            <p className="subs-note">Budgets are optional monthly limits you set for yourself. They don't block payments - they show how much of the limit is used.</p>
          </>
        )}
        {tab === "allowances" && <Allowances onSubmit={setRequest} />}
      </main>
    </div>
  );
}

function BudgetRow({ id, label }: { id: string; label: string }) {
  const ledger = useLedger();
  const [open, setOpen] = useState(false);
  const [amt, setAmt] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const budget = ledger.budgets[id] ?? 0;
  const spent = spentInMonth(ledger, new Date(), id);
  const pct = budget ? Math.min(100, (spent / budget) * 100) : 0;

  const save = async () => {
    if (!amt.trim()) {
      setSaving(true);
      try {
        await setBudget(id, 0);
        setErr(null);
        setOpen(false);
      } catch (error) {
        setErr((error as Error).message);
      } finally {
        setSaving(false);
      }
      return;
    }
    const p = rupeesToPaise(amt);
    if (!Number.isFinite(p) || p <= 0) return setErr("Enter an amount in ₹");
    setSaving(true);
    try {
      await setBudget(id, p);
      setErr(null);
      setOpen(false);
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className={`budget-row ${open ? "budget-row--open" : ""}`}>
      <button type="button" className="budget-row__head" aria-expanded={open} onClick={() => { setOpen((v) => !v); setAmt(budget ? String(budget / 100) : ""); }}>
        <span className="subs-row__text">
          <span className="subs-row__name">{label}</span>
          <span className="subs-row__sub">{budget ? `Limit ${inr(budget)} / month` : "No monthly limit set"}</span>
        </span>
        <span className="budget-row__left"><strong>{inr(spent)}</strong><small>spent</small></span>
      </button>
      {budget > 0 && <div className="budget-row__bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>}
      {open && (
        <div className="budget-row__body">
          <Field label="Monthly limit" prefix="₹" inputMode="decimal" value={amt} onChange={setAmt} placeholder="Leave empty for no limit" error={err} />
          <div className="prof-actions">
            <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save limit"}</button>
          </div>
        </div>
      )}
    </li>
  );
}

const PURPOSES = ["Travel", "Meals", "Internet / phone", "Client entertainment", "Other"];

function Allowances({ onSubmit }: { onSubmit: (r: PaymentRequest) => void }) {
  const ledger = useLedger();
  const list = employees.use();
  const [empId, setEmpId] = useState("");
  const [purpose, setPurpose] = useState(PURPOSES[0]);
  const [amt, setAmt] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const mine = ledger.payments.filter((p) => p.serviceId === "budget");

  if (adding) return <EmployeeForm onClose={() => setAdding(false)} />;
  const current = list.find((e) => e.id === empId) ?? list[0];

  const go = () => {
    const p = rupeesToPaise(amt);
    if (!current) return setErr("Add an employee first");
    if (!Number.isFinite(p) || p < 100) return setErr("Enter an amount in ₹ (min ₹1)");
    setErr(null);
    onSubmit({
      serviceId: "budget",
      serviceLabel: "Employee Allowances",
      payeeName: current.name,
      payeeMark: markOf(current.name),
      title: `${purpose} allowance`,
      lines: [{ label: `${purpose} allowance`, paise: p }],
      totalPaise: p,
      rail: "Allowance",
      ref: `${current.id}|${purpose}|${p}|${new Date().toISOString().slice(0, 10)}`,
      meta: [
        { label: "Employee", value: `${current.name} (${current.empId})` },
        { label: "Payout to", value: current.upi },
      ],
    });
  };

  const done = mine.filter((p) => p.status !== "waiting_approval").slice(0, 6);
  return (
    <>
      <PendingApprovals payments={mine} />
      <h2 className="subs-h">Send an allowance</h2>
      {list.length === 0 ? (
        <p className="cat-empty">No employees yet.</p>
      ) : (
        <div className="prof-form">
          <SelectField label="Employee" value={current?.id ?? ""} onChange={setEmpId} options={list.map((e) => ({ value: e.id, label: `${e.name} · ${e.role}` }))} />
          <SelectField label="Purpose" value={purpose} onChange={setPurpose} options={PURPOSES.map((p) => ({ value: p, label: p }))} />
          <Field label="Amount" prefix="₹" inputMode="decimal" value={amt} onChange={setAmt} placeholder="0" error={err} />
          <button type="button" className="btn btn--primary" onClick={go}>Continue</button>
        </div>
      )}
      <button type="button" className="btn btn--outline" style={{ marginTop: 12 }} onClick={() => setAdding(true)}>+ Add an employee</button>
      {done.length > 0 && (
        <>
          <h2 className="subs-h">Recent allowances</h2>
          <ul className="subs-list">
            {done.map((p) => (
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
    </>
  );
}
