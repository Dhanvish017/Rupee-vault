import { useState, type ChangeEvent } from "react";
import { readSheet, type CellValue } from "read-excel-file/browser";
import { DESIGNATION_SALARY_RUPEES, type EmployeeDesignation, type EmployeeImportInput } from "../../data/services";
import { inr } from "../../data/subscriptions";
import { importCompanyEmployees } from "../../lib/auth";
import { refreshCompanyData } from "../../lib/companyData";
import { ServiceHeader } from "./shared";

const REQUIRED_HEADERS = [
  "slno",
  "name",
  "department",
  "designation",
  "bankaccountnumber",
  "ifsccode",
  "bankname",
  "emailid",
] as const;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_EMPLOYEES = 500;
type WorkbookCell = CellValue | null;

function headerKey(value: WorkbookCell | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

function cellText(value: WorkbookCell | undefined): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  return "";
}

function parseEmployeeRows(rows: WorkbookCell[][]): EmployeeImportInput[] {
  const headerRowIndex = rows.findIndex((row) => row.some((cell) => headerKey(cell)));
  if (headerRowIndex < 0) throw new Error("The spreadsheet is empty.");
  const headers = rows[headerRowIndex].map(headerKey);
  const indexes = new Map<string, number>();
  headers.forEach((header, index) => {
    if (!header) return;
    if (!REQUIRED_HEADERS.includes(header as (typeof REQUIRED_HEADERS)[number])) {
      throw new Error(`Unknown column "${String(rows[headerRowIndex][index])}". Use the required employee columns shown below.`);
    }
    if (indexes.has(header)) throw new Error(`The "${header}" column appears more than once.`);
    indexes.set(header, index);
  });
  const missing = REQUIRED_HEADERS.filter((header) => !indexes.has(header));
  if (missing.length) {
    throw new Error(`Missing Excel columns: ${missing.join(", ")}.`);
  }

  const dataRows = rows.slice(headerRowIndex + 1).filter((row) => row.some((cell) => cell !== null && cell !== undefined && cell !== ""));
  if (!dataRows.length) throw new Error("The spreadsheet has headers but no employee rows.");
  if (dataRows.length > MAX_EMPLOYEES) throw new Error(`Upload no more than ${MAX_EMPLOYEES} employees at a time.`);

  const employees: EmployeeImportInput[] = [];
  const serials = new Set<string>();
  const errors: string[] = [];
  dataRows.forEach((row, index) => {
    const rowNumber = headerRowIndex + index + 2;
    const value = (header: (typeof REQUIRED_HEADERS)[number]) => row[indexes.get(header)!];
    const serialNo = cellText(value("slno"));
    const name = cellText(value("name"));
    const department = cellText(value("department"));
    const designationValue = cellText(value("designation")).toUpperCase();
    const accountCell = value("bankaccountnumber");
    const accountNumber = typeof accountCell === "string" ? accountCell.trim() : "";
    const ifsc = cellText(value("ifsccode")).toUpperCase();
    const bankName = cellText(value("bankname"));
    const email = cellText(value("emailid")).toLowerCase();
    const rowErrors: string[] = [];

    if (!/^[A-Za-z0-9._/-]{1,20}$/.test(serialNo)) rowErrors.push("invalid Sl No.");
    if (name.length < 2 || name.length > 100) rowErrors.push("invalid name");
    if (!department || department.length > 80) rowErrors.push("invalid department");
    if (!Object.prototype.hasOwnProperty.call(DESIGNATION_SALARY_RUPEES, designationValue)) rowErrors.push("unknown designation");
    if (!/^\d{9,18}$/.test(accountNumber)) {
      rowErrors.push(typeof accountCell === "number" ? "bank account cells must be formatted as Text" : "invalid bank account number");
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) rowErrors.push("invalid IFSC");
    if (bankName.length < 2 || bankName.length > 100) rowErrors.push("invalid bank name");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) rowErrors.push("invalid email ID");
    const serialKey = serialNo.toLowerCase();
    if (serialNo && serials.has(serialKey)) rowErrors.push("duplicate Sl No. in this file");

    if (rowErrors.length) {
      errors.push(`Row ${rowNumber}: ${rowErrors.join(", ")}.`);
      return;
    }
    serials.add(serialKey);
    employees.push({
      serialNo,
      name,
      department,
      designation: designationValue as EmployeeDesignation,
      accountNumber,
      ifsc,
      bankName,
      email,
    });
  });
  if (errors.length) throw new Error(errors.join(" "));
  return employees;
}

export default function EmployeeUpload({ onClose }: { onClose: () => void }) {
  const [employees, setEmployees] = useState<EmployeeImportInput[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setEmployees([]);
    setFileName("");
    setError(null);
    setImportedCount(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Choose an .xlsx Excel workbook.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("The Excel file must be 5 MB or smaller.");
      return;
    }
    try {
      const sheetRows = await readSheet(file);
      setEmployees(parseEmployeeRows(sheetRows));
      setFileName(file.name);
    } catch (e) {
      setError((e as Error).message || "Could not read the Excel workbook.");
    }
  };

  const importFile = async () => {
    if (!employees.length || importedCount !== null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await importCompanyEmployees(employees);
      setImportedCount(result.insertedCount);
      try {
        await refreshCompanyData();
        onClose();
      } catch (e) {
        setError(`${result.insertedCount} employees were saved, but the list could not be refreshed. Reload the page to see them. ${(e as Error).message}`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const grossTotalPaise = employees.reduce((total, employee) => total + DESIGNATION_SALARY_RUPEES[employee.designation] * 100, 0);

  return (
    <div className="screen screen--subs">
      <ServiceHeader title="Upload employee sheet" sub="Import payroll records from Excel" onBack={onClose} />
      <main className="cat-body subs-body">
        <div className="prof-form">
          <p className="subs-note">
            Required columns: Sl No., Name, Department, Designation, Bank Account Number, IFSC Code, Bank Name, Email ID.
            Designations set gross monthly salary. Format bank-account cells as Text to preserve every digit.
          </p>
          <label className="prof-field">
            <span className="field-label">Excel workbook (.xlsx)</span>
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void chooseFile(event)} aria-label="Choose Excel workbook" />
            <span className="prof-hint">The workbook is parsed in this browser; only validated employee records are sent to the server.</span>
          </label>
          {fileName && <p className="subs-note">Selected: {fileName}</p>}
          {employees.length > 0 && (
            <>
              <p className="callout" role="status">
                {employees.length} employees · gross monthly payroll {inr(grossTotalPaise)}
              </p>
              <ul className="subs-list" aria-label="Employee import preview">
                {employees.slice(0, 10).map((employee) => (
                  <li key={employee.serialNo} className="subs-row">
                    <span className="subs-row__text">
                      <span className="subs-row__name">{employee.serialNo} · {employee.name}</span>
                      <span className="subs-row__sub">{employee.department} · {employee.designation} · {inr(DESIGNATION_SALARY_RUPEES[employee.designation] * 100)} gross / month</span>
                    </span>
                  </li>
                ))}
              </ul>
              {employees.length > 10 && <p className="subs-note">Showing the first 10 employees in the preview.</p>}
            </>
          )}
          {error && <p className="callout callout--warn" role="alert">{error}</p>}
          <button type="button" className="btn btn--primary" disabled={busy || !employees.length || importedCount !== null} onClick={() => void importFile()}>
            {busy ? "Importing…" : importedCount !== null ? `${importedCount} employees imported` : `Import ${employees.length || ""} employees`}
          </button>
        </div>
      </main>
    </div>
  );
}
