/**
 * Shapes for the service categories. NO sample records live here any more:
 * billers, vendors, landlords and employees are created by the user (see lib/stores.ts) and start empty.
 */

/** A utility / internet / water provider the company pays regularly. */
export interface Biller {
  id: string;
  serviceId: "electricity" | "internet" | "water";
  name: string;
  mark: string;
  /** the customer / consumer / account number printed on the bill */
  consumerNo: string;
}

export interface Vendor {
  id: string;
  serviceId: "housekeeping" | "catering" | "maintenance" | "security";
  name: string;
  mark: string;
  gstin: string;
  account: string; // masked on screen
  ifsc: string;
  /** typical GST rate on their invoices, % */
  gstRate: number;
  /** TDS section + rate that normally applies (TDS on contractor payments) */
  tds: { section: string; rate: number };
  note: string;
}

export interface Property {
  id: string;
  name: string;
  landlord: string;
  mark: string;
  monthlyRentPaise: number;
  gstRate: number; // GST on commercial rent when the landlord is GST-registered
  tdsRate: number; // Sec 194-I, 10% on rent of land/building
  gstin: string;
  account: string;
  ifsc: string;
}

export const DESIGNATION_SALARY_RUPEES = {
  T1: 18_000,
  T2: 23_000,
  T3: 25_000,
  L1: 25_000,
  L2: 28_000,
  L3: 32_000,
  E1: 30_000,
  E2: 40_000,
  E3: 50_000,
} as const;

export type EmployeeDesignation = keyof typeof DESIGNATION_SALARY_RUPEES;

export interface EmployeeImportInput {
  serialNo: string;
  name: string;
  department: string;
  designation: EmployeeDesignation;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  email: string;
}

export interface Employee {
  id: string;
  name: string;
  empId: string;
  role: string;
  serialNo?: string;
  department?: string;
  designation?: EmployeeDesignation;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  email?: string;
  legacyRecord?: boolean;
  /** Legacy UPI/account value from earlier employee records. */
  upi: string;
  /** Monthly gross salary in integer paise, derived from designation on the server. */
  salaryPaise: number;
}

export const markOf = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
