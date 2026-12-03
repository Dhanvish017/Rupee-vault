import { apiRequest } from "./auth";

export interface SuperAdminDashboardStats {
  metrics: {
    totalOrganizations: number;
    activeOrganizations: number;
    pendingApprovals: number;
    suspendedOrganizations: number;
    activeSubscriptions: number;
    expiredSubscriptions: number;
    totalRegisteredUsers: number;
    pendingUserApprovals: number;
    totalTransactions: number;
    platformActivityScore: number;
  };
  charts: {
    onboardingTrends: Array<{ month: string; monthKey?: string; fullLabel?: string; count: number; cumulativeCount?: number }>;
    activeVsSuspended: { active: number; suspended: number; pending: number; expired: number };
    planDistribution: Array<{ plan: string; count: number }>;
    expiryTrends: Array<{ label: string; count: number }>;
    organizationActivity: Array<{ month: string; activeCount: number }>;
    transactionTrends: Array<{ month: string; volumePaise: number; count: number }>;
  };
  recentActivities: Array<{
    id: string;
    action: string;
    title: string;
    description: string;
    time: string;
    companyName: string;
    icon?: string;
    color?: string;
  }>;
  pendingOnboarding: Array<{
    id: string;
    name: string;
    cin: string;
    gstin: string;
    createdAt: string;
    status: string;
  }>;
  subscriptionsNearingExpiry: Array<{
    id: string;
    companyName: string;
    planName: string;
    expiryDate: string;
    daysLeft: number;
  }>;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  status: "pending" | "under_review" | "approved" | "active" | "rejected" | "suspended" | "expired";
  cin: string;
  gstin: string;
  company_type?: string;
  industry?: string;
  address?: string;
  city?: string;
  state?: string;
  pin_code?: string;
  country?: string;
  rep_name?: string;
  rep_designation?: string;
  rep_email?: string;
  rep_phone?: string;
  admin_name?: string;
  admin_email?: string;
  admin_phone?: string;
  admin_password?: string;
  created_at: string;
  updated_at?: string;
  internal_remarks?: string;
  suspension_reason?: string;
  user_count?: number;
  subscription?: {
    id: string;
    plan_id: string;
    plan_name: string;
    status: string;
    start_date: string;
    expiry_date: string;
    grace_period_days: number;
    billing_cycle?: string;
    max_users?: number;
    max_transaction_limit_paise?: number;
    features_json?: string;
  } | null;
}

export interface SubscriptionPlanRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  monthly_price_paise: number;
  annual_price_paise: number;
  duration_months: number;
  max_users: number;
  max_transaction_limit_paise: number;
  features: string[];
  grace_period_days: number;
  status: "active" | "inactive";
  created_at: string;
}

export interface OrgSubscriptionRecord {
  id: string;
  company_id: string;
  company_name: string;
  plan_id: string;
  plan_name: string;
  billing_cycle: "monthly" | "annual";
  start_date: string;
  expiry_date: string;
  grace_period_days: number;
  auto_renew: boolean;
  status: "trial" | "active" | "renewal_due" | "expired" | "suspended" | "cancelled";
  created_at: string;
  days_remaining?: number;
}

export interface OrgAdminRecord {
  id: string;
  email: string;
  name?: string;
  phone?: string;
  company_id: string;
  company_name: string;
  role: string;
  status: "active" | "disabled";
  email_verified_at: string | null;
  created_at: string;
  password?: string;
}

export interface AuditLogRecord {
  id: string;
  company_id: string | null;
  company_name?: string;
  user_id: string | null;
  user_email?: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_json: string | null;
  after_json: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

export const fetchSuperAdminDashboardStats = () =>
  apiRequest<SuperAdminDashboardStats>("/api/superadmin/dashboard-stats");

export const fetchOrganizations = (params?: { status?: string; search?: string; page?: number; limit?: number }) => {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);
  if (params?.page) query.set("page", String(params.page));
  if (params?.limit) query.set("limit", String(params.limit));
  return apiRequest<{ organizations: OrganizationRecord[]; total: number; page: number; limit: number }>(
    `/api/superadmin/organizations?${query.toString()}`
  );
};

export const fetchOrganizationDetails = (id: string) =>
  apiRequest<{
    ok: boolean;
    organization: OrganizationRecord;
    admin?: {
      id: string;
      name?: string;
      email: string;
      phone?: string;
      role: string;
      status: string;
      last_login_at?: string;
      created_at: string;
    } | null;
    users: Array<{ id: string; email: string; role: string; created_at: string; name?: string; phone?: string; status?: string }>;
    subscription?: {
      id: string;
      plan_id: string;
      plan_name: string;
      plan_code?: string;
      status: string;
      start_date: string;
      expiry_date: string;
      grace_period_days: number;
      billing_cycle: string;
      amount_paise: number;
      max_users?: number;
      max_transaction_limit_paise?: number;
      features_json?: string;
      plan_description?: string;
    } | null;
    transactions: Array<{ id: string; amount_paise: number; status: string; created_at: string }>;
    recentPayments?: Array<{ id: string; amount_paise: number; status: string; created_at: string }>;
    audits: AuditLogRecord[];
    recentAudits?: AuditLogRecord[];
  }>(`/api/superadmin/organizations/${encodeURIComponent(id)}`);

export const onboardOrganization = (payload: any) =>
  apiRequest<{ ok: true; organization: OrganizationRecord; adminUserId?: string; tempPassword?: string }>(
    "/api/superadmin/organizations",
    { method: "POST", body: JSON.stringify(payload) }
  );

export const updateOrganization = (id: string, payload: any) =>
  apiRequest<{ ok: true; organization: OrganizationRecord }>(
    `/api/superadmin/organizations/${encodeURIComponent(id)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );

export const updateOrganizationStatus = (id: string, status: string, remarks?: string, suspensionReason?: string) =>
  apiRequest<{ ok: true; status: string }>(
    `/api/superadmin/organizations/${encodeURIComponent(id)}/status`,
    { method: "POST", body: JSON.stringify({ status, remarks, suspensionReason }) }
  );

export const validateIdentifiers = (cin: string, gstin: string, companyId?: string) =>
  apiRequest<{
    cin: { valid: boolean; error?: string; duplicate?: boolean };
    gstin: { valid: boolean; error?: string; duplicate?: boolean };
  }>("/api/superadmin/validate-identifiers", {
    method: "POST",
    body: JSON.stringify({ cin, gstin, companyId }),
  });

export const fetchSubscriptionPlans = () =>
  apiRequest<{ plans: SubscriptionPlanRecord[] }>("/api/superadmin/plans");

export const saveSubscriptionPlan = (plan: Partial<SubscriptionPlanRecord>) =>
  plan.id
    ? apiRequest<{ ok: true; plan: SubscriptionPlanRecord }>(`/api/superadmin/plans/${encodeURIComponent(plan.id)}`, {
        method: "PUT",
        body: JSON.stringify(plan),
      })
    : apiRequest<{ ok: true; plan: SubscriptionPlanRecord }>("/api/superadmin/plans", {
        method: "POST",
        body: JSON.stringify(plan),
      });

export const fetchOrgSubscriptions = () =>
  apiRequest<{ subscriptions: OrgSubscriptionRecord[] }>("/api/superadmin/subscriptions");

export const renewSubscription = (id: string, durationMonths = 1) =>
  apiRequest<{ ok: true; subscription: OrgSubscriptionRecord }>(
    `/api/superadmin/subscriptions/${encodeURIComponent(id)}/renew`,
    { method: "POST", body: JSON.stringify({ durationMonths }) }
  );

export const changeSubscriptionPlan = (id: string, planId: string, billingCycle: "monthly" | "annual" = "monthly") =>
  apiRequest<{ ok: true; subscription: OrgSubscriptionRecord }>(
    `/api/superadmin/subscriptions/${encodeURIComponent(id)}/change-plan`,
    { method: "POST", body: JSON.stringify({ planId, billingCycle }) }
  );

export const fetchOrgAdmins = () =>
  apiRequest<{ admins: OrgAdminRecord[] }>("/api/superadmin/admins");

export const resetOrgAdminPassword = (userId: string) =>
  apiRequest<{ ok: true; temporaryPassword: string }>(
    `/api/superadmin/admins/${encodeURIComponent(userId)}/reset-password`,
    { method: "POST" }
  );

export const toggleOrgAdminStatus = (userId: string, status: "active" | "disabled") =>
  apiRequest<{ ok: true; status: string }>(
    `/api/superadmin/admins/${encodeURIComponent(userId)}/toggle-status`,
    { method: "POST", body: JSON.stringify({ status }) }
  );

export const fetchAuditLogs = (params?: { search?: string; action?: string; companyId?: string; limit?: number }) => {
  const query = new URLSearchParams();
  if (params?.search) query.set("search", params.search);
  if (params?.action) query.set("action", params.action);
  if (params?.companyId) query.set("companyId", params.companyId);
  if (params?.limit) query.set("limit", String(params.limit));
  return apiRequest<{ logs: AuditLogRecord[] }>(`/api/superadmin/audit?${query.toString()}`);
};

export const downloadAuditLogsCsv = async (params?: { search?: string; action?: string; companyId?: string }) => {
  const query = new URLSearchParams();
  if (params?.search) query.set("search", params.search);
  if (params?.action) query.set("action", params.action);
  if (params?.companyId) query.set("companyId", params.companyId);
  const response = await apiRequest<Response>(`/api/superadmin/audit/export?${query.toString()}`, {}, { raw: true });
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "platform-audit-log.csv";
  link.click();
  URL.revokeObjectURL(link.href);
};

export interface SuperAdminTicketRecord {
  id: string;
  ticket_number: string;
  company_id: string;
  company_name: string;
  subject: string;
  category: string;
  priority: "low" | "normal" | "high" | "critical" | string;
  message: string;
  status: "open" | "in_progress" | "resolved" | string;
  user_email: string;
  resolution_note: string;
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SuperAdminTicketsSummary {
  total: number;
  open: number;
  in_progress: number;
  resolved: number;
}

export const fetchPlatformTickets = (params?: {
  status?: string;
  priority?: string;
  companyId?: string;
  search?: string;
}) => {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.priority) query.set("priority", params.priority);
  if (params?.companyId) query.set("companyId", params.companyId);
  if (params?.search) query.set("search", params.search);
  const qs = query.toString();
  return apiRequest<{ tickets: SuperAdminTicketRecord[]; summary: SuperAdminTicketsSummary }>(
    `/api/superadmin/tickets${qs ? `?${qs}` : ""}`
  );
};

export const updatePlatformTicket = (
  ticketId: string,
  payload: { status: "open" | "in_progress" | "resolved"; resolution_note?: string }
) =>
  apiRequest<{ success: boolean; ticket: SuperAdminTicketRecord }>(
    `/api/superadmin/tickets/${encodeURIComponent(ticketId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
