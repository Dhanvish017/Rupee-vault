import { useState } from "react";
import { ChevronRightIcon, ShieldSmallIcon, WalletIcon } from "../../components/Icons";
import { inr } from "../../data/subscriptions";
import { markOf } from "../../data/services";
import { paymentsFor, useLedger } from "../../lib/ledger";
import { employees as employeeStore } from "../../lib/stores";
import { EmployeeForm } from "./Employees";
import EmployeeUpload from "./EmployeeUpload";
import { PendingApprovals, RecentPayments, ServiceHeader, monthKey, monthName } from "./shared";

type Mode = "menu" | "payroll" | "agency";

interface Props {
  initialMode?: Mode;
  onExit: () => void;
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
  if (mode === "payroll") return <Payroll onExit={() => initialMode === "payroll" ? onExit() : setMode("menu")} />;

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
                <span className="subs-row__sub">Manage employee records and gross salary totals</span>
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
  const EMPLOYEES = employeeStore.use();
  const payrollEmployees = EMPLOYEES.filter((employee) => !!employee.designation && !!employee.accountNumber);
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const [removeError, setRemoveError] = useState<string | null>(null);
  const sel = new Set(payrollEmployees.filter((e) => !deselected.has(e.id)).map((e) => e.id));
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const chosen = payrollEmployees.filter((e) => sel.has(e.id));
  const total = chosen.reduce((a, e) => a + e.salaryPaise, 0);
  const removeLegacyEmployee = async (id: string) => {
    const employee = EMPLOYEES.find((entry) => entry.id === id);
    if (!employee || !window.confirm(`Remove legacy employee record for ${employee.name}?`)) return;
    setRemoveError(null);
    try {
      await employeeStore.remove(id);
    } catch (error) {
      setRemoveError((error as Error).message);
    }
  };

  if (adding) return <EmployeeForm onClose={() => setAdding(false)} />;
  if (uploading) return <EmployeeUpload onClose={() => setUploading(false)} />;

  return (
    <div className="screen screen--subs screen--has-bar">
      <ServiceHeader title="Salary payroll" sub={`Gross salaries · ${monthName(month)}`} onBack={onExit} />
      <main className="cat-body subs-body">
        <p className="callout callout--warn" role="status">
          Employee payouts to bank accounts are not connected in this version. This screen manages payroll records only; no money will be moved.
        </p>
        <div className="payroll-head">
          <h2 className="subs-h" style={{ margin: 0 }}>Employees</h2>
          {payrollEmployees.length > 0 && (
            <button
              type="button"
              className="link-btn"
              onClick={() => setDeselected(sel.size === payrollEmployees.length ? new Set(payrollEmployees.map((e) => e.id)) : new Set())}
            >
              {sel.size === payrollEmployees.length ? "Clear all" : "Select all"}
            </button>
          )}
        </div>
        <ul className="subs-list">
          {EMPLOYEES.map((e) => {
            const eligible = !!e.designation && !!e.accountNumber;
            if (!eligible) {
              return (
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
              );
            }
            const on = sel.has(e.id);
            return (
              <li key={e.id}>
                <label className={`subs-row emp-row ${on ? "emp-row--on" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const n = new Set(deselected);
                      if (on) n.add(e.id);
                      else n.delete(e.id);
                      setDeselected(n);
                    }}
                  />
                  <span className="mark">{markOf(e.name)}</span>
                  <span className="subs-row__text">
                    <span className="subs-row__name">{e.name}</span>
                    <span className="subs-row__sub">{e.department ?? e.role} · {e.designation ?? e.empId} · Sl No. {e.serialNo ?? e.empId}</span>
                  </span>
                  <strong>{inr(e.salaryPaise)}</strong>
                </label>
              </li>
            );
          })}
        </ul>
        {payrollEmployees.length === 0 && <p className="cat-empty">No complete employee records yet. Add an employee or upload an Excel sheet.</p>}
        {removeError && <p className="callout callout--warn" role="alert">{removeError}</p>}
        <div className="prof-actions">
          <button type="button" className="btn btn--outline" onClick={() => setAdding(true)}>+ Add an employee</button>
          <button type="button" className="btn btn--outline" onClick={() => setUploading(true)}>Upload Excel sheet</button>
        </div>
        <p className="subs-note">Gross monthly salaries are fixed by designation. Bank details are stored encrypted and masked in the employee list.</p>
      </main>
      <div className="pay-bar">
        <div className="pay-bar__total"><span>{chosen.length} employees · gross payroll</span><strong>{inr(total)}</strong></div>
        <button type="button" className="btn btn--primary pay-bar__btn" disabled>
          Payouts unavailable
        </button>
      </div>
    </div>
  );
}
