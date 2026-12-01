import { apiFetch } from "./api/client";

export interface PayrollEmployee {
  id: number | null;
  user_id?: number | null;
  organization_id: number;
  company_employee_id?: string | null;
  serial_no?: string | null;
  full_name: string;
  email: string;
  phone?: string | null;
  department?: string | null;
  designation: string;
  designation_grade?: string;
  salary_paise: number;
  account_holder_name?: string;
  account_number_masked: string;
  account_last4?: string;
  ifsc_code: string;
  bank_name: string;
  razorpay_contact_id?: string | null;
  razorpay_fund_account_id?: string | null;
  registration_status: "registered" | "pending" | "failed" | "needs_bank_details";
  registration_error?: string | null;
  registered_at?: string | null;
  is_active: boolean;
}

export interface PayrollConfig {
  mode: "test";
  testModeActive: boolean;
  keyIdPrefix: string | null;
  accountNumberConfigured: boolean;
  webhookSecretConfigured: boolean;
  supportedStatuses: string[];
}

export interface PayrollItem {
  id: number;
  payroll_run_id: number;
  organization_id: number;
  beneficiary_id: number;
  employee_name: string;
  employee_email: string;
  designation: string;
  department?: string | null;
  salary_paise: number;
  currency: string;
  account_number_masked: string;
  account_last4: string;
  ifsc_code: string;
  razorpay_contact_id?: string | null;
  razorpay_fund_account_id?: string | null;
  idempotency_key: string;
  razorpay_payout_id?: string | null;
  status: string;
  utr?: string | null;
  failure_reason?: string | null;
  initiated_at?: string | null;
  processed_at?: string | null;
  created_at: string;
  updated_at: string;
  run_code?: string;
  payroll_month?: string;
  payout_mode?: string;
  environment?: string;
  run_status?: string;
}

export interface PayrollRun {
  id: number;
  run_code: string;
  organization_id: number;
  payroll_month: string;
  payout_mode: string;
  environment: string;
  employee_count: number;
  total_amount_paise: number;
  status: string;
  notes?: string | null;
  executed_at?: string | null;
  created_at: string;
  updated_at: string;
  status_counts?: Record<string, number>;
  items?: PayrollItem[];
}

export interface PayoutEvent {
  id: number;
  payroll_run_id?: number | null;
  payroll_item_id?: number | null;
  razorpay_payout_id?: string | null;
  event_type: string;
  status?: string | null;
  signature_verified: number;
  created_at: string;
}

export const fetchPayrollConfig = () =>
  apiFetch<PayrollConfig>("/api/payroll/config");

export const fetchPayrollEmployees = () =>
  apiFetch<{ mode: string; designation_salaries: Record<string, number>; employees: PayrollEmployee[] }>(
    "/api/payroll/employees"
  );

export const registerPayrollBeneficiary = (
  employeeId: number | string,
  bankDetails?: {
    account_number?: string;
    ifsc_code?: string;
    bank_name?: string;
    account_holder_name?: string;
    designation?: string;
    user_id?: number;
  }
) =>
  apiFetch<{ success: boolean; mode: string; message: string; employee: PayrollEmployee }>(
    `/api/payroll/employees/${encodeURIComponent(String(employeeId))}/register`,
    {
      method: "POST",
      body: JSON.stringify(bankDetails || {}),
    }
  );

export const previewPayroll = (employeeIds: number[]) =>
  apiFetch<{
    mode: string;
    employee_count: number;
    total_amount_paise: number;
    unregistered_count: number;
    ready_for_payout: boolean;
    employees: PayrollEmployee[];
  }>("/api/payroll/preview", {
    method: "POST",
    body: JSON.stringify({ employeeIds }),
  });

export const createPayrollRun = (payload: {
  employeeIds: number[];
  payrollMonth: string;
  payoutMode?: string;
  notes?: string;
}) =>
  apiFetch<{ success: boolean; mode: string; run: PayrollRun; items: PayrollItem[] }>("/api/payroll/runs", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const fetchPayrollRuns = () =>
  apiFetch<{ mode: string; runs: PayrollRun[] }>("/api/payroll/runs");

export const fetchPayrollRun = (id: number | string) =>
  apiFetch<{ mode: string; run: PayrollRun; items: PayrollItem[]; events: PayoutEvent[] }>(
    `/api/payroll/runs/${encodeURIComponent(String(id))}`
  );

export const executePayrollRun = (id: number | string, autoRegisterBeneficiaries = false) =>
  apiFetch<{ success: boolean; mode: string; note: string; run: PayrollRun; items: PayrollItem[] }>(
    `/api/payroll/runs/${encodeURIComponent(String(id))}/execute`,
    {
      method: "POST",
      body: JSON.stringify({ autoRegisterBeneficiaries }),
    }
  );

export const syncPayrollRun = (id: number | string) =>
  apiFetch<{ mode: string; run: PayrollRun; items: PayrollItem[]; sync_errors: unknown[] }>(
    `/api/payroll/runs/${encodeURIComponent(String(id))}/sync`,
    { method: "POST" }
  );

export const fetchPayoutHistory = (status?: string) =>
  apiFetch<{ mode: string; items: PayrollItem[]; events: PayoutEvent[] }>(
    status && status !== "all"
      ? `/api/payroll/history?status=${encodeURIComponent(status)}`
      : "/api/payroll/history"
  );
