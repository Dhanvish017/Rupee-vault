import { apiFetch } from "./api/client";

export interface EmployeeOverview {
  metrics: {
    total_allocated_paise: number;
    available_balance_paise: number;
    total_spent_paise: number;
    reserved_paise: number;
    active_policies_count: number;
    transactions_count: number;
  };
  walletSummary: {
    total_allocated_paise: number;
    available_balance_paise: number;
    total_spent_paise: number;
    reserved_paise: number;
    upcoming_expiry: string | null;
  };
  activePolicies: EmployeePolicy[];
  recentTransactions: EmployeeTransaction[];
  recentScans: QRScanAttempt[];
  notifications: EmployeeNotification[];
}

export interface AllowedMerchant {
  merchant_name: string;
  merchant_code: string;
  category: string;
}

export interface EmployeePolicy {
  id: string;
  policy_name: string;
  description: string;
  policy_type: string;
  currency: string;
  requested_amount_paise: number;
  approved_amount_paise: number;
  allocated_amount_paise: number;
  used_amount_paise: number;
  emp_allocated_paise?: number;
  emp_used_paise?: number;
  start_date: string;
  end_date: string;
  expiry_date: string;
  daily_spending_limit_paise: number;
  per_tx_limit_paise: number;
  status: string;
  reviewed_by?: string;
  reviewed_at?: string;
  allocation_reference?: string;
  finance_comments?: string;
  allowed_merchants?: AllowedMerchant[];
}

export interface PolicyDetailResponse {
  policy: EmployeePolicy;
  merchants: AllowedMerchant[];
  timeline: { id: string; event: string; actor: string; comments: string; created_at: string }[];
  transactions: EmployeeTransaction[];
}

export interface LedgerEntry {
  id: string;
  created_at: string;
  direction: 'DEBIT' | 'CREDIT';
  type: string;
  amount_paise: number;
  details: string;
  reference: string;
}

export interface EmployeeWalletData {
  balance: {
    total_allocated_paise: number;
    available_balance_paise: number;
    total_spent_paise: number;
    reserved_paise: number;
  };
  policies: {
    id: string;
    policy_name: string;
    policy_type: string;
    expiry_date: string;
    status: string;
    allocated_paise: number;
    used_paise: number;
    remaining_paise: number;
    daily_spending_limit_paise: number;
    per_tx_limit_paise: number;
  }[];
  ledger: LedgerEntry[];
}

export interface QRScanAttempt {
  id: string;
  merchant_name?: string;
  merchant_code?: string;
  category?: string;
  amount_paise: number;
  scan_status: string;
  rejection_reason?: string;
  payment_status: string;
  scanned_at: string;
}

export interface QRValidationResult {
  authorized: boolean;
  status: 'AUTHORIZED' | 'UNAUTHORIZED_MERCHANT' | 'INSUFFICIENT_BALANCE' | 'LIMIT_EXCEEDED' | 'POLICY_EXPIRED' | 'INVALID_QR';
  reason?: string;
  scan_id?: string;
  merchant?: {
    id: string;
    merchant_name: string;
    merchant_code: string;
    category: string;
  };
  policy?: EmployeePolicy;
  available_balance_paise?: number;
  amount_paise?: number;
  limits?: {
    per_tx_limit_paise: number;
    daily_spending_limit_paise: number;
  };
}

export interface EmployeeTransaction {
  id: string;
  employee_id: string;
  policy_id: string;
  policy_name: string;
  merchant_id?: string;
  merchant_name: string;
  merchant_code: string;
  category: string;
  amount_paise: number;
  status: 'SUCCESS' | 'FAILED' | 'REVERSED' | 'REFUNDED';
  rejection_reason?: string;
  idempotency_key?: string;
  payment_method: string;
  receipt_number: string;
  reference_note?: string;
  created_at: string;
}

export interface SpendingAnalysis {
  categoryBreakdown: { category: string; total_paise: number; tx_count: number }[];
  policyBreakdown: { policy_id: string; policy_name: string; total_paise: number; tx_count: number }[];
  topMerchants: { merchant_name: string; category: string; total_paise: number; visit_count: number }[];
  monthlyTrends: { month: string; total_paise: number; tx_count: number }[];
  totalSpentPaise: number;
}

export interface EmployeeNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  read: number;
  created_at: string;
}

export interface EmployeeProfile {
  id: string;
  employee_id: string;
  name: string;
  email: string;
  phone?: string;
  department_name?: string;
  designation?: string;
  reporting_manager?: string;
  joining_date?: string;
  employment_type?: string;
  dob?: string;
  gender?: string;
  address?: string;
  status: string;
  corporate_allowance_paise: number;
  corporate_spent_paise: number;
  company_name?: string;
}

export interface MonitoringScanAttempt {
  id: string;
  employee_name: string;
  merchant_name?: string;
  merchant_code?: string;
  category?: string;
  amount_paise: number;
  scan_status: string;
  rejection_reason?: string;
  payment_status: string;
  scanned_at: string;
}

export interface MonitoringTreasuryReturn {
  id: string;
  policy_name: string;
  employee_name: string;
  original_allocated_paise: number;
  total_spent_paise: number;
  unused_returned_paise: number;
  return_reference: string;
  return_status: string;
  processed_at: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, options);
}

export const employeeApi = {
  getOverview: () => request<EmployeeOverview>("/api/employee/overview"),
  getPolicies: () => request<{ policies: EmployeePolicy[] }>("/api/employee/policies"),
  getPolicyDetail: (id: string) => request<PolicyDetailResponse>(`/api/employee/policies/${id}`),
  getWallet: () => request<EmployeeWalletData>("/api/employee/wallet"),
  validateQR: (qr_payload: string, amount_paise?: number) =>
    request<QRValidationResult>("/api/employee/qr/validate", {
      method: "POST",
      body: JSON.stringify({ qr_payload, amount_paise }),
    }),
  payQR: (payload: {
    policy_id: string;
    merchant_code: string;
    amount_paise: number;
    idempotency_key?: string;
    reference_note?: string;
    scan_id?: string;
  }) =>
    request<{ success: boolean; transaction: EmployeeTransaction; receipt: any; message: string }>(
      "/api/employee/qr/pay",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  getTransactions: () => request<{ transactions: EmployeeTransaction[] }>("/api/employee/transactions"),
  getReceipt: (txId: string) => request<{ receipt: any }>(`/api/employee/transactions/${txId}/receipt`),
  getSpendingAnalysis: () => request<SpendingAnalysis>("/api/employee/spending-analysis"),
  getNotifications: () => request<{ notifications: EmployeeNotification[] }>("/api/employee/notifications"),
  markNotificationRead: (id: string) =>
    request<{ success: boolean }>(`/api/employee/notifications/${id}/read`, { method: "PATCH" }),
  markAllNotificationsRead: () =>
    request<{ success: boolean }>("/api/employee/notifications/read-all", { method: "POST" }),
  getProfile: () => request<{ profile: EmployeeProfile }>("/api/employee/profile"),
  updateProfile: (data: { phone?: string; address?: string }) =>
    request<{ success: boolean; profile: EmployeeProfile; message: string }>("/api/employee/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  triggerEvaluateExpirations: () =>
    request<{ success: boolean; expiredPolicies: any[] }>("/api/employee/policies/evaluate-expirations", {
      method: "POST",
    }),

  // Organization Admin Monitoring
  getOrgMonitoringScans: () =>
    request<{ scans: MonitoringScanAttempt[] }>("/api/organization/monitoring/qr-scans"),
  getOrgMonitoringTreasuryReturns: () =>
    request<{ returns: MonitoringTreasuryReturn[] }>("/api/organization/monitoring/treasury-returns"),
  getOrgMonitoringSpending: () =>
    request<{ spending: any[] }>("/api/organization/monitoring/employee-spending"),
};
