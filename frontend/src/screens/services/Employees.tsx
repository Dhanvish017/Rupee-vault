import { useState } from "react";
import { DESIGNATION_SALARY_RUPEES, type EmployeeDesignation } from "../../data/services";
import { employees } from "../../lib/stores";
import { inr } from "../../data/subscriptions";
import { lookupIfsc } from "../../lib/utilityApis";
import { registerPayrollBeneficiary } from "../../lib/payroll";
import { Field, SelectField, ServiceHeader } from "./shared";

const designationOptions = [
  { value: "", label: "Select a designation" },
  ...Object.entries(DESIGNATION_SALARY_RUPEES).map(([code, salary]) => ({
    value: code,
    label: `${code} — ${inr(salary * 100)} gross / month`,
  })),
];

type EmployeeFormState = {
  serialNo: string;
  name: string;
  department: string;
  designation: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  email: string;
};

const emptyForm: EmployeeFormState = {
  serialNo: "",
  name: "",
  department: "",
  designation: "",
  accountNumber: "",
  ifsc: "",
  bankName: "",
  email: "",
};

/** Add-employee form, used by payroll and by employee allowances. */
export function EmployeeForm({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState(emptyForm);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [registerWithRazorpay, setRegisterWithRazorpay] = useState(true);
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null);
  const [lookingUpIfsc, setLookingUpIfsc] = useState(false);
  const [ifscBranch, setIfscBranch] = useState<string | null>(null);

  const handleIfscChange = (val: string) => {
    const code = val.toUpperCase().trim();
    setForm((prev) => ({ ...prev, ifsc: code }));
    if (code.length === 11 && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) {
      setLookingUpIfsc(true);
      void lookupIfsc(code)
        .then((res) => {
          setForm((prev) => ({ ...prev, bankName: `${res.bank}` }));
          setIfscBranch(`${res.branch}, ${res.city}`);
        })
        .catch(() => {})
        .finally(() => setLookingUpIfsc(false));
    } else {
      setIfscBranch(null);
    }
  };
  const designation = form.designation as EmployeeDesignation;
  const invalid = {
    serialNo: !/^[A-Za-z0-9._/-]{1,20}$/.test(form.serialNo.trim()),
    name: form.name.trim().length < 2,
    department: form.department.trim().length < 1,
    designation: !(designation in DESIGNATION_SALARY_RUPEES),
    accountNumber: !/^\d{9,18}$/.test(form.accountNumber.trim()),
    ifsc: !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc.trim().toUpperCase()),
    bankName: form.bankName.trim().length < 2,
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()),
  };
  const error = (key: keyof typeof invalid, message: string) => (touched && invalid[key] ? message : null);
  const save = async () => {
    setTouched(true);
    if (Object.values(invalid).some(Boolean)) return;
    setSaveError(null);
    setSaving(true);
    try {
      let recordId = savedRecordId;
      if (!recordId) {
        const added = await employees.add({
          name: form.name.trim(),
          empId: form.serialNo.trim(),
          serialNo: form.serialNo.trim(),
          role: form.department.trim(),
          department: form.department.trim(),
          designation,
          upi: "",
          accountNumber: form.accountNumber.trim(),
          ifsc: form.ifsc.trim().toUpperCase(),
          bankName: form.bankName.trim(),
          email: form.email.trim().toLowerCase(),
          salaryPaise: DESIGNATION_SALARY_RUPEES[designation] * 100,
        });
        recordId = added.id;
        setSavedRecordId(recordId);
      }

      if (registerWithRazorpay && recordId) {
        await registerPayrollBeneficiary(recordId);
      }
      onClose();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="screen screen--subs">
      <ServiceHeader title="Add an employee" sub="Payroll & RazorpayX Beneficiary · TEST MODE" onBack={onClose} />
      <main className="cat-body subs-body">
        <p className="callout" role="status">
          <strong>🧪 TEST MODE:</strong> Bank numbers are encrypted (AES-256) in SQLite. Enabling beneficiary registration creates a RazorpayX Test Contact and Bank Fund Account.
        </p>
        <div className="prof-form">
          <Field label="Sl No." value={form.serialNo} onChange={(v) => setForm({ ...form, serialNo: v })} error={error("serialNo", "Enter a unique serial number")} maxLength={20} />
          <Field label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} error={error("name", "Enter the employee's name")} maxLength={100} />
          <Field label="Department" value={form.department} onChange={(v) => setForm({ ...form, department: v })} error={error("department", "Enter a department")} maxLength={80} />
          <div>
            <SelectField
              label="Designation"
              value={form.designation}
              onChange={(v) => setForm({ ...form, designation: v })}
              options={designationOptions}
            />
            {error("designation", "Select a valid designation") && <span className="prof-err">{error("designation", "Select a valid designation")}</span>}
          </div>
          {designation in DESIGNATION_SALARY_RUPEES && (
            <p className="callout" role="status">
              Fixed gross salary: <strong>{inr(DESIGNATION_SALARY_RUPEES[designation] * 100)} per month</strong>
            </p>
          )}
          <Field label="Bank account number" value={form.accountNumber} onChange={(v) => setForm({ ...form, accountNumber: v })} error={error("accountNumber", "Enter 9–18 digits")} inputMode="numeric" maxLength={18} />
          <Field
            label="IFSC code"
            value={form.ifsc}
            onChange={handleIfscChange}
            error={error("ifsc", "Enter a valid IFSC code (e.g. HDFC0001234)")}
            upper
            maxLength={11}
            hint={lookingUpIfsc ? "⚡ Fetching bank details…" : ifscBranch ? `✓ Branch: ${ifscBranch}` : "11-character bank IFSC"}
          />
          <Field
            label="Bank name"
            value={form.bankName}
            onChange={(v) => setForm({ ...form, bankName: v })}
            error={error("bankName", "Enter the bank name")}
            maxLength={100}
            hint={ifscBranch ? "Auto-detected from IFSC" : undefined}
          />
          <Field label="Email ID" value={form.email} onChange={(v) => setForm({ ...form, email: v })} error={error("email", "Enter a valid email address")} maxLength={254} />
          <label className="subs-row" style={{ cursor: "pointer", padding: "10px 12px" }}>
            <input
              type="checkbox"
              checked={registerWithRazorpay}
              onChange={(e) => setRegisterWithRazorpay(e.target.checked)}
            />
            <span className="subs-row__text">
              <span className="subs-row__name">Register as RazorpayX Beneficiary (Test Mode)</span>
              <span className="subs-row__sub">Creates Contact ID & Bank Fund Account ID immediately</span>
            </span>
          </label>
          {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
          <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving & registering…" : registerWithRazorpay ? "Save & register beneficiary" : "Save employee"}
          </button>
        </div>
      </main>
    </div>
  );
}
