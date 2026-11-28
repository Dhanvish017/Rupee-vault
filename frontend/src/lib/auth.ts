import type { PaymentRecord, PaymentRequest } from "./ledger";
import type { CompanyProfile } from "../data/companyProfile";
import type { Biller, Employee, EmployeeImportInput, Property, Vendor } from "../data/services";
import type { ActiveSubscription } from "./subStore";
import {
  apiFetch,
  clearAccessToken,
  getAccessToken,
  idToString,
  setAccessToken,
  type ApiError,
} from "./api/client";

export { apiFetch as apiRequest, ApiError, getAccessToken };

export interface AuthUser {
  id: string;
  companyId: string;
  email: string;
  role: "superadmin" | "admin" | "employee" | "finance" | "vendor" | "maker" | "approver" | "viewer";
  fullName?: string;
  organizationName?: string | null;
  credentialsImmutable?: boolean;
  isPlatformAdmin?: boolean;
  companyStatus?: "pending" | "under_review" | "approved" | "active" | "rejected" | "suspended" | "expired";
}

interface RawUser {
  id: number;
  email: string;
  full_name: string;
  role: string;
  organization_id: number | null;
  organization_name?: string | null;
  credentials_immutable?: boolean;
}

export interface LoginChallenge {
  mfaRequired: true;
  mfaToken: string;
  emailHint: string | null;
  deliveryMode: string | null;
  demoCode?: string | null;
}

export type AuthResult = LoginChallenge | { user: AuthUser };

export interface CaptchaChallenge {
  captcha_id: string;
  image_png: string;
}

export const fetchCaptcha = () => apiFetch<CaptchaChallenge>("/api/auth/captcha", {}, { auth: false });

let pendingMfaToken = "";

const ROLE_MAP: Record<string, AuthUser["role"]> = {
  super_admin: "superadmin",
  org_admin: "admin",
  employee: "employee",
  finance: "finance",
  vendor: "vendor",
};

function adaptUser(raw: RawUser): AuthUser {
  return {
    id: idToString(raw.id),
    companyId: idToString(raw.organization_id),
    email: raw.email,
    role: ROLE_MAP[raw.role] ?? (raw.role as AuthUser["role"]),
    fullName: raw.full_name,
    organizationName: raw.organization_name ?? null,
    credentialsImmutable: Boolean(raw.credentials_immutable),
    isPlatformAdmin: raw.role === "super_admin",
    companyStatus: raw.role === "super_admin" ? undefined : "active",
  };
}

/** OAuth2 password form + server-issued single-use captcha, then an emailed MFA code. */
export async function login(
  email: string,
  password: string,
  captchaId = "",
  captchaAnswer = "",
): Promise<LoginChallenge> {
  const form = new URLSearchParams();
  form.set("username", email);
  form.set("password", password);
  form.set("captcha_id", captchaId);
  form.set("captcha_answer", captchaAnswer);
  const result = await apiFetch<{
    mfa_required: boolean;
    mfa_token: string | null;
    email_hint: string | null;
    delivery_mode: string | null;
    demo_code?: string | null;
  }>(
    "/api/auth/login",
    { method: "POST", body: form },
    { auth: false },
  );
  pendingMfaToken = result.mfa_token ?? "";
  return {
    mfaRequired: true,
    mfaToken: pendingMfaToken,
    emailHint: result.email_hint,
    deliveryMode: result.delivery_mode,
    demoCode: result.demo_code ?? null,
  };
}

export async function confirmMfa(mfaToken: string, code: string): Promise<AuthUser> {
  const result = await apiFetch<{ access_token: string; token_type?: string }>(
    "/api/auth/mfa",
    { method: "POST", body: JSON.stringify({ mfa_token: mfaToken, code }) },
    { auth: false },
  );
  setAccessToken(result.access_token);
  pendingMfaToken = "";
  return fetchMe();
}

export async function resendMfa(mfaToken: string): Promise<{ email_hint: string | null; delivery_mode: string | null }> {
  return apiFetch(
    "/api/auth/mfa/resend",
    {
      method: "POST",
      body: JSON.stringify({ mfa_token: mfaToken }),
    },
    { auth: false },
  );
}

export async function fetchMe(): Promise<AuthUser> {
  return adaptUser(await apiFetch<RawUser>("/api/auth/me"));
}

export const currentUser = async (): Promise<{ user: AuthUser }> => ({ user: await fetchMe() });

export async function logout(): Promise<{ ok: true }> {
  try {
    await apiFetch<{ message: string }>("/api/auth/logout", { method: "POST" });
  } finally {
    pendingMfaToken = "";
    clearAccessToken(true);
  }
  return { ok: true };
}

/** Kept for older screens; the sign-in flow now uses confirmMfa(mfaToken, code). */
export async function verifyEmail(_email: string, code: string): Promise<{ user: AuthUser }> {
  if (!pendingMfaToken) throw new Error("Start sign-in again to receive a verification code.");
  return { user: await confirmMfa(pendingMfaToken, code) };
}

export async function resendVerification(_email: string): Promise<{ ok: true }> {
  if (!pendingMfaToken) throw new Error("Start sign-in again to request a verification code.");
  await resendMfa(pendingMfaToken);
  return { ok: true };
}

export const bootstrap = async (): Promise<never> => {
  throw new Error("Organizations are created by a super admin. Please sign in.");
};

export const requestPasswordReset = (email: string) =>
  apiFetch<{ ok: true; message: string }>("/api/auth/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });

export const confirmPasswordReset = (email: string, code: string, password: string) =>
  apiFetch<{ ok: true; message: string }>("/api/auth/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({ email, code, password }),
  });

export const createPaymentRequest = (request: PaymentRequest & { id: string }) =>
  apiFetch<{ record: PaymentRecord; duplicate: boolean }>("/api/payments/requests", {
    method: "POST",
    body: JSON.stringify(request),
  });

export const approvePaymentRequest = (id: string) =>
  apiFetch<{ record: PaymentRecord }>(`/api/payments/requests/${encodeURIComponent(id)}/approve`, { method: "POST" });

export const rejectPaymentRequest = (id: string) =>
  apiFetch<{ record: PaymentRecord }>(`/api/payments/requests/${encodeURIComponent(id)}/reject`, { method: "POST" });

export const fetchPaymentRequests = (status = "waiting_approval") =>
  apiFetch<{ records: PaymentRecord[] }>(`/api/payments/requests?status=${encodeURIComponent(status)}`);

export interface CompanyDataSnapshot {
  companyName: string;
  profile: CompanyProfile | null;
  budgets: Record<string, number>;
  billers: Biller[];
  vendors: Vendor[];
  properties: Property[];
  employees: Employee[];
  subscriptions: ActiveSubscription[];
  payments: PaymentRecord[];
}

export type CompanyCollection = "profile" | "budgets" | "billers" | "vendors" | "properties" | "employees" | "subscriptions";

export const fetchCompanyData = () => apiFetch<CompanyDataSnapshot>("/api/company/data");
export const saveCompanyRecord = (collection: CompanyCollection, id: string, record: unknown) =>
  apiFetch<{ record: unknown }>(`/api/company/data/${collection}/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ record }),
  });
export const deleteCompanyRecord = (collection: CompanyCollection, id: string) =>
  apiFetch<{ ok: true }>(`/api/company/data/${collection}/${encodeURIComponent(id)}`, { method: "DELETE" });
export const importLegacyCompanyData = (data: Omit<CompanyDataSnapshot, "companyName" | "payments"> & { legacyPayments?: unknown[] }) =>
  apiFetch<{ insertedCounts: Record<CompanyCollection, number>; legacyPaymentsImported: number }>("/api/company/data/import", {
    method: "POST",
    body: JSON.stringify(data),
  });
export const importCompanyEmployees = (records: EmployeeImportInput[]) =>
  apiFetch<{ insertedCount: number }>("/api/company/data/employees/import", {
    method: "POST",
    body: JSON.stringify({ employees: records }),
  });

export interface AuditEntry {
  created_at: string;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip: string | null;
  user_agent: string | null;
  before_json: string | null;
  after_json: string | null;
}

export interface ApprovalRules {
  thresholdPaise: number;
  alwaysApprovalCategories: string[];
  requiredApprovers: number;
}

export const fetchApprovalRules = () => apiFetch<ApprovalRules>("/api/company/approval-rules");

type RawAuditRow = {
  id?: number | string;
  created_at?: string;
  actor_name?: string | null;
  action?: string;
  object_type?: string;
  object_id?: number | string | null;
  details?: Record<string, unknown> | null;
};

/** The legacy /api/audit route returns a bare array; adapt it to the new UI shape. */
export const fetchAudit = async (filters: { from?: string; to?: string; action?: string } = {}) => {
  const raw = await apiFetch<RawAuditRow[] | { records: AuditEntry[] }>("/api/audit");
  const baseline: AuditEntry[] = Array.isArray(raw)
    ? raw.map((row) => ({
        created_at: row.created_at ?? "",
        actor_email: row.actor_name ?? null,
        action: row.action ?? "",
        entity_type: row.object_type ?? "",
        entity_id: row.id === undefined ? null : String(row.id),
        ip: null,
        user_agent: null,
        before_json: null,
        after_json: row.details ? JSON.stringify(row.details) : null,
      }))
    : raw.records;
  const from = filters.from ? new Date(filters.from).getTime() : null;
  const to = filters.to ? new Date(`${filters.to}T23:59:59`).getTime() : null;
  const records = baseline.filter((entry) => {
    const time = new Date(entry.created_at).getTime();
    if (from !== null && Number.isFinite(time) && time < from) return false;
    if (to !== null && Number.isFinite(time) && time > to) return false;
    if (filters.action && !entry.action.toLowerCase().includes(filters.action.toLowerCase())) return false;
    return true;
  });
  return { records };
};

export const auditCsvUrl = (filters: { from?: string; to?: string; action?: string } = {}) => {
  const params = new URLSearchParams({ format: "csv" });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return `/api/audit?${params}`;
};

/** Authenticated CSV download: browser navigation cannot carry a Bearer token. */
export const downloadAuditCsv = async (
  filters: { from?: string; to?: string; action?: string } = {},
  filename = "audit-log.csv",
) => {
  const response = await apiFetch<Response>(auditCsvUrl(filters), {}, { raw: true });
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
};

export interface OrgMember {
  id: string;
  email: string;
  role: string;
  created_at: string;
  email_verified_at: string | null;
}

export interface MyOrganizationPayload {
  organization: {
    id: string;
    name: string;
    cin?: string;
    gstin?: string;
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
    status: string;
    created_at: string;
  };
  subscription: {
    id: string;
    plan_name?: string;
    plan_code?: string;
    max_users?: number;
    max_transaction_limit_paise?: number;
    features_json?: string;
    billing_cycle?: string;
    start_date: string;
    expiry_date: string;
    status: string;
    auto_renew?: number;
  } | null;
  users: OrgMember[];
  approvalRules: ApprovalRules;
  stats: {
    totalPayments: number;
    totalAmountPaise: number;
    pendingApprovals: number;
    totalUsers: number;
  };
  audits: AuditEntry[];
}

export const fetchMyOrganization = () => apiFetch<MyOrganizationPayload>("/api/company/my-organization");

export const fetchCompanyUsers = () => apiFetch<{ users: OrgMember[] }>("/api/company/users");

export const createCompanyUser = (data: { email: string; password: string; role: string }) =>
  apiFetch<{ user: { id: string; email: string; role: string } }>("/api/company/users", {
    method: "POST",
    body: JSON.stringify(data),
  });

export const updateApprovalRules = (rules: ApprovalRules) =>
  apiFetch<{ ok: true; rules: ApprovalRules }>("/api/company/approval-rules", {
    method: "PUT",
    body: JSON.stringify(rules),
  });
