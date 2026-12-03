import { apiRequest } from "./auth";

export interface OrgDashboardSummary {
  totalEmployees: number;
  financeTeamCount: number;
  totalDepartments: number;
  verifiedVendors: number;
  enabledServices: number;
  totalFundsPaise: number;
  availablePaise: number;
  allocatedPaise: number;
  reservedPaise: number;
  totalExpensesPaise: number;
}

export interface OrgDepartment {
  id: string;
  name: string;
  code: string;
  description?: string;
  budget_paise: number;
  status: "active" | "inactive";
  member_count?: number;
  employee_count?: number;
  allocated_paise?: number;
  total_allocated_paise?: number;
  created_at: string;
}

export interface OrgEmployee {
  id: string;
  employee_id: string;
  name: string;
  email: string;
  phone?: string;
  department_id?: string;
  department_name?: string;
  designation?: string;
  reporting_manager?: string;
  joining_date?: string;
  employment_type?: string;
  dob?: string;
  gender?: string;
  address?: string;
  status: "active" | "inactive" | "disabled";
  corporate_allowance_paise: number;
  corporate_spent_paise: number;
  created_at: string;
  beneficiary_id?: number | null;
  salary_paise?: number;
  account_number_masked?: string;
  ifsc_code?: string;
  bank_name?: string;
  razorpay_contact_id?: string | null;
  razorpay_fund_account_id?: string | null;
  registration_status?: "registered" | "pending" | "failed" | "needs_bank_details";
  registration_error?: string | null;
}

export interface OrgFinanceProfile {
  id: string;
  employee_id?: string;
  name: string;
  email: string;
  phone?: string;
  department?: string;
  designation: string;
  permissions_json: string;
  status: "active" | "inactive";
  created_at: string;
}

export interface OrgVendor {
  id: string;
  vendor_code: string;
  name: string;
  contact_person?: string;
  email?: string;
  phone?: string;
  address?: string;
  gstin?: string;
  category: string;
  service_description?: string;
  account_holder_name?: string;
  bank_name?: string;
  account_number?: string;
  account_number_masked?: string;
  ifsc_code?: string;
  upi_id?: string;
  status: "verified" | "pending" | "rejected" | "suspended";
  created_at: string;
}

export interface OrgWorkspaceUser {
  id: number;
  name: string;
  email: string;
  role: string;
  status: "Active" | "Disabled";
  created_at: string;
}

export const formatINR = (paise: number = 0) =>
  `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export interface OrgMerchant {
  id: string;
  vendor_id?: string;
  vendor_name?: string;
  merchant_name: string;
  merchant_code: string;
  category: string;
  merchant_type?: string;
  address?: string;
  verification_status: "verified" | "pending" | "rejected";
  created_at: string;
}

export interface OrgWalletLedgerEntry {
  id: string;
  type: string;
  amount_paise: number;
  balance_after_paise: number;
  description: string;
  reference_id?: string;
  actor_email?: string;
  created_at: string;
}

export interface CorporatePolicy {
  id: string;
  policy_name: string;
  description?: string;
  policy_type: string;
  currency: string;
  requested_amount_paise: number;
  approved_amount_paise: number;
  allocated_amount_paise: number;
  used_amount_paise: number;
  validity_option: string;
  start_date: string;
  end_date: string;
  expiry_date: string;
  daily_spending_limit_paise?: number;
  per_tx_limit_paise?: number;
  status: string;
  created_by?: string;
  submitted_by?: string;
  submitted_at?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  finance_comments?: string;
  allocation_reference?: string;
  allocation_completed_at?: string;
  suspended_at?: string;
  updated_at?: string;
  timeline?: Array<{ id?: string; event?: string; actor?: string; comments?: string; created_at?: string }>;
  employee_count?: number;
  merchant_count?: number;
  created_at: string;
}

export interface OrgServiceItem {
  id: string;
  service_key: string;
  service_name: string;
  description: string;
  icon: string;
  enabled: number;
}

export interface OrgNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  is_read: number;
  created_at: string;
}

export interface OrgSupportTicket {
  id: string;
  ticket_number: string;
  subject: string;
  category: string;
  message: string;
  status: string;
  priority: string;
  user_email: string;
  resolution_note?: string;
  resolved_by?: string;
  resolved_at?: string | null;
  created_at: string;
  updated_at?: string;
}

// ---------------- API Call Helpers ----------------

export async function fetchOrgProfile() {
  return apiRequest<{
    organization: any;
    subscription: any;
    approvalRules: any;
  }>("/api/organization/profile");
}

export async function updateOrgProfile(payload: any) {
  return apiRequest<{ success: boolean; message: string }>("/api/organization/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgDashboard() {
  return apiRequest<{
    summary: OrgDashboardSummary;
    departments: OrgDepartment[];
    recentActivities: any[];
    monthlyData: { month: string; funds: number; expenses: number }[];
  }>("/api/organization/dashboard");
}

export async function fetchOrgEmployees() {
  return apiRequest<{ employees: OrgEmployee[] }>("/api/organization/employees");
}

export async function createOrgEmployee(
  payload: Partial<OrgEmployee> & {
    password?: string;
    account_number?: string;
    account_holder_name?: string;
    register_beneficiary?: boolean;
  }
) {
  return apiRequest<{ success: boolean; id: string; message: string; beneficiary?: any }>("/api/organization/employees", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateOrgEmployee(id: string, payload: Partial<OrgEmployee>) {
  return apiRequest<{ success: boolean; message: string }>(`/api/organization/employees/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function toggleOrgEmployeeStatus(id: string, status: string) {
  return apiRequest<{ success: boolean; message: string }>(`/api/organization/employees/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function fetchOrgFinanceUsers() {
  return apiRequest<{ financeUsers: OrgFinanceProfile[] }>("/api/organization/finance-users");
}

export async function createOrgFinanceUser(payload: Partial<OrgFinanceProfile> & { permissions?: string[]; password?: string }) {
  return apiRequest<{ success: boolean; id: string; message: string }>("/api/organization/finance-users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateOrgFinanceUser(id: string, payload: Partial<OrgFinanceProfile> & { permissions?: string[] }) {
  return apiRequest<{ success: boolean; message: string }>(`/api/organization/finance-users/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgDepartments() {
  return apiRequest<{ departments: OrgDepartment[] }>("/api/organization/departments");
}

export async function createOrgDepartment(payload: Partial<OrgDepartment>) {
  return apiRequest<{ success: boolean; id: string; message: string }>("/api/organization/departments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateOrgDepartment(id: string, payload: Partial<OrgDepartment>) {
  return apiRequest<{ success: boolean; message: string }>(`/api/organization/departments/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgVendors() {
  return apiRequest<{ vendors: OrgVendor[]; merchants: OrgMerchant[] }>("/api/organization/vendors");
}

export async function createOrgVendor(payload: Partial<OrgVendor> & { merchant_codes?: { name?: string; code: string; category?: string }[] }) {
  return apiRequest<{ success: boolean; id: string; message: string }>("/api/organization/vendors", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgWorkspaceUsers() {
  return apiRequest<{ users: OrgWorkspaceUser[] }>("/api/organization/workspace-users");
}

export async function createVendorAccount(payload: {
  full_name: string;
  email: string;
  password: string;
  phone?: string;
  merchant_code?: string;
}) {
  return apiRequest<{ id: number; email: string; full_name: string; merchant_code: string; role: string }>(
    "/api/organization/vendors/accounts",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function setVendorAccess(accountId: number, active: boolean) {
  return apiRequest<{ success: boolean; active: boolean }>(
    `/api/organization/vendors/accounts/${accountId}/access`,
    {
      method: "PATCH",
      body: JSON.stringify({ active }),
    }
  );
}

export async function fetchOrgMerchantCodes() {
  return apiRequest<{ merchants: OrgMerchant[] }>("/api/organization/merchant-codes");
}

export async function fetchOrgWallet() {
  return apiRequest<{ wallet: any; ledger: OrgWalletLedgerEntry[] }>("/api/organization/wallet");
}

export async function fetchOrgPolicies() {
  return apiRequest<{ policies: CorporatePolicy[] }>("/api/organization/policies");
}

export async function createOrgPolicy(payload: any) {
  return apiRequest<{ success: boolean; policyId: string; status: string; message: string }>("/api/organization/policies", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgPolicyTimeline(policyId: string) {
  return apiRequest<{
    policy: CorporatePolicy;
    employees: any[];
    merchants: any[];
    timeline: any[];
  }>(`/api/organization/policies/${policyId}/timeline`);
}

export async function approveOrgPolicy(policyId: string, comments?: string) {
  return apiRequest<{ success: boolean; status: string; allocationReference: string; message: string }>(`/api/organization/policies/${policyId}/approve`, {
    method: "POST",
    body: JSON.stringify({ comments }),
  });
}

export async function rejectOrgPolicy(policyId: string, rejection_reason: string) {
  return apiRequest<{ success: boolean; status: string; message: string }>(`/api/organization/policies/${policyId}/reject`, {
    method: "POST",
    body: JSON.stringify({ rejection_reason }),
  });
}

export async function fetchOrgServices() {
  return apiRequest<{ services: OrgServiceItem[] }>("/api/organization/services");
}

export async function saveOrgServices(services: { service_key: string; enabled: boolean }[]) {
  return apiRequest<{ success: boolean; message: string }>("/api/organization/services", {
    method: "PUT",
    body: JSON.stringify({ services }),
  });
}

export async function fetchOrgSubscription() {
  return apiRequest<{
    subscription: any;
    usage: any;
    reminder: any;
    renewalRequests: any[];
    message?: string;
  }>("/api/organization/subscription");
}

export async function submitSubscriptionRenewalRequest(payload: any) {
  return apiRequest<{ success: boolean; requestId: string; message: string }>("/api/organization/subscription/renewal-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchOrgReports(reportType: string) {
  return apiRequest<{ reportType: string; records: any[] }>(`/api/organization/reports?type=${reportType}`);
}

export async function fetchOrgNotifications() {
  return apiRequest<{ notifications: OrgNotification[]; unreadCount: number }>("/api/notifications");
}

export async function markNotificationRead(id: string) {
  return apiRequest<{ success: boolean }>(`/api/notifications/${id}/read`, { method: "PATCH" });
}

export async function markAllNotificationsRead() {
  return apiRequest<{ success: boolean }>("/api/notifications/read-all", { method: "POST" });
}

export async function fetchOrgSupportTickets() {
  return apiRequest<{ tickets: OrgSupportTicket[] }>("/api/organization/support/tickets");
}

export async function submitOrgSupportTicket(payload: { subject: string; category?: string; message: string; priority?: string }) {
  return apiRequest<{ success: boolean; ticketNumber: string; message: string }>("/api/organization/support/tickets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

