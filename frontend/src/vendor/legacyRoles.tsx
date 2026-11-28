import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import "./vendor.css";
import { ThemeToggle } from "../theme";
import { useAutoDismiss } from "../useAutoDismiss";

const API = import.meta.env.VITE_API_URL ?? "/api";

type SessionUser = { full_name: string; email: string; role: string; organization_name?: string | null };
export type Person = { id: number; name: string; email: string; role: string; status: string; created_at: string | null; credentials_immutable?: boolean };
type MerchantRow = {
  id: number; code: string; name: string; mcc?: string | null; category?: string; category_label?: string;
  location?: string; city?: string | null; address?: string | null;
  lat?: number | null; lng?: number | null; status: string;
  pin_code?: string | null; upi_vpa?: string | null; receiving_account?: string | null; verified_at?: string | null;
  provider_merchant_id?: string | null; verification_status?: string; company_approval?: string;
  is_active?: boolean; payable?: boolean; mcc_channel_verified?: boolean; mcc_note?: string;
  payment_provider?: string | null; data_source?: string | null; simulated?: boolean;
};
// type PolicyRow = {
//   id: number; name: string; status: string; beneficiary_id: number | null; beneficiary: string;
//   budget: string; budget_remaining: string; max_transaction: string; merchant_ids: string[];
//   allowed_mcc: string[]; valid_until: string | null; milestone_required: boolean;
// };
type PolicyRow = {
  id: number; name: string; status: string; beneficiary_id: number | null; beneficiary: string;
  finance_review_reason?: string | null;
  finance_reviewed_at?: string | null;
  beneficiary_ids?: number[];
  budget: string; budget_remaining: string; max_transaction: string; merchant_ids: string[];
  allowed_mcc: string[]; valid_from?: string | null; valid_until: string | null; milestone_required: boolean;
  total_per_employee_cap?: string; timezone?: string; auto_return_on_expiry?: boolean;
  weekly_window?: { timezone?: string; days?: string[]; start?: string; end?: string } | null;
};
type Allocation = {
  token_uid: string; owner_id: number; owner: string; policy_id: number; policy: string;
  merchant_ids: string[]; allowed_mcc: string[]; max_transaction: string;
  initial_amount: string; remaining: string; status: string; valid_until: string | null;
};
type Tx = { id: number; kind: string; amount: string; from_account: string; to_account: string; status: string; reason: string | null; created_at: string | null; payer_name?: string; payer_id?: string; description?: string };
type AuditRow = { id: number; action: string; actor: string; object_type: string; object_id: string; created_at: string | null };
type MerchantHistoryRow = { id: number; merchant_name: string; merchant_code: string; decision: "Approved" | "Declined"; actor: string; created_at: string | null };
type InvoiceRow = { id: number; number: string; amount: string; milestone: string; evidence: string; status: string; milestone_approved: boolean };
// type ExceptionRow = { id: number; status: string; justification: string; amount: string; reason: string | null; to_account: string };
type ExceptionRow = {
  id: number;
  status: string;
  justification: string;
  decision_reason: string | null;
  amount: string;
  reason: string | null;
  to_account: string;
};
type FinanceServiceKey =
  | "software_subscriptions"
  | "office_rent"
  | "electricity"
  | "internet_wifi"
  | "drinking_water"
  | "housekeeping"
  | "catering"
  | "office_maintenance"
  | "security_salary"
  | "cloud_azure"
  | "corporate_budget";
type BillingCycle = "monthly" | "quarterly" | "yearly" | "one_time";
type FinanceService = {
  id: number;
  key: FinanceServiceKey;
  name: string;
  description: string;
  enabled: boolean;
  configured: boolean;
  autopay_enabled: boolean;
  reminder_enabled: boolean;
  amount: string | null;
  billing_cycle: BillingCycle | null;
  next_due_date: string | null;
  provider_name: string | null;
  account_reference: string | null;
  metadata?: Record<string, unknown>;
  is_bill_service?: boolean;
  payable?: boolean;
};
type FinancePayment = {
  id: number;
  service_id: number;
  service_key: FinanceServiceKey | "";
  service_name: string;
  amount: string;
  status: string;
  payment_method: string;
  autopay: boolean;
  due_date: string | null;
  paid_at: string | null;
  reference: string | null;
  description: string | null;
  ledger_transaction_id?: string | null;
  created_at?: string | null;
};
type CorporateBudget = {
  annual_budget: string;
  monthly_budget: string;
  spent_this_month: string;
  spent_this_year: string;
  remaining_monthly: string;
  remaining_yearly: string;
  period_month?: number;
  period_year?: number;
};
type FinanceReminder = {
  id: string;
  kind: "service" | "subscription";
  service_id: number | null;
  subscription_id: number | null;
  name: string;
  provider_name: string | null;
  amount: string | null;
  due_date: string | null;
  days_until: number;
  autopay: boolean;
};
type SoftwareSubscription = {
  id: number;
  provider_name: string;
  plan_name: string;
  seats: number;
  amount: string;
  billing_cycle: BillingCycle;
  next_due_date: string | null;
  autopay_enabled: boolean;
  reminder_enabled: boolean;
  account_reference: string | null;
  status: string;
};
export type Workspace = {
  id: number; role: string; name: string; email: string; organization: string | null;
  users?: Person[]; merchants?: MerchantRow[]; policies?: PolicyRow[]; transactions?: Tx[];
  audit?: AuditRow[]; ledger_valid?: boolean; ledger_checked?: number;
  merchant_history?: MerchantHistoryRow[];
  wallet?: { balance: string; spendable: string; allocations: Allocation[] }; payments?: Tx[];
  treasury_balance?: string; allocations?: Allocation[]; exceptions?: ExceptionRow[]; invoices?: InvoiceRow[];
  balance?: string;
  account_balance?: string;
  vendor_merchant?: MerchantRow | null; vendor_qr_payload?: string | null;
  finance_services?: FinanceService[];
  finance_payments?: FinancePayment[];
  corporate_budget?: CorporateBudget | null;
  finance_subscriptions?: SoftwareSubscription[];
  finance_reminders?: FinanceReminder[];
};

const money = (value: string | number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value));
const when = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : "—";

async function call<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  const data = await response.json().catch(() => null);
  // Gateway uses 202 for PENDING_APPROVAL; treat that as a successful response body.
  if (!response.ok && response.status !== 202) {
    const detail = data?.detail ?? data?.message ?? data?.code;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status}).`);
  }
  return data as T;
}

function Shell({ title, role, name, pages, page, onPage, onLogout, children }: {
  title: string; role: string; name: string; pages: { id: string; label: string }[];
  page: string; onPage: (id: string) => void; onLogout: () => void; children: ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [page]);
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setNavOpen(false); };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [navOpen]);

  return <div className={`role-shell${navOpen ? " role-nav-open" : ""}`}>
    <header className="role-top">
      <div className="role-brand-row">
        {pages.length > 0 && (
          <button
            type="button"
            className="role-menu-toggle"
            aria-label={navOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={navOpen}
            aria-controls="role-primary-navigation"
            onClick={() => setNavOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
        )}
        <div className="role-logo"><span>₹</span><strong>E-Rupee</strong></div>
      </div>
      <div className="role-top-right">
        <span className="role-chip"><b>{name.slice(0, 1).toUpperCase()}</b><span><strong>{name}</strong><small>{role}{title ? ` · ${title}` : ""}</small></span></span>
        <button type="button" className="role-ghost role-logout" onClick={onLogout}>Logout</button>
      </div>
    </header>
    <ThemeToggle />
    {pages.length > 0 && navOpen && <button type="button" className="role-nav-backdrop" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
    <div className={`role-layout${pages.length === 0 ? " role-layout-solo" : ""}`}>
      {pages.length > 0 && <nav id="role-primary-navigation" className={`role-nav${navOpen ? " is-open" : ""}`} aria-label="Workspace">
        {pages.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === page ? "active" : ""}
            aria-current={item.id === page ? "page" : undefined}
            onClick={() => { onPage(item.id); setNavOpen(false); }}
          >
            {item.label}
          </button>
        ))}
      </nav>}
      <main className="role-main">{children}</main>
    </div>
  </div>;
}

function Stats({ items }: { items: [string, string][] }) {
  return <div className="role-stats">{items.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>;
}

function Notice({ text, tone }: { text: string; tone: "ok" | "bad" }) {
  return <p className={`role-alert ${tone}`} role="status">{text}</p>;
}

export function RoleShell({ user, token, onLogout }: { user: SessionUser; token: string; onLogout: () => void }) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(
    user.role === "org_admin" || user.role === "vendor" ? "dashboard" : user.role === "employee" ? "wallet" : "home",
  );
  const [busy, setBusy] = useState(false);

  useAutoDismiss(notice, setNotice);
  useAutoDismiss(error, setError);

  const load = useCallback(() => {
    call<Workspace>("/workspace", token).then((next) => { setData(next); setError(""); }).catch((reason: Error) => setError(reason.message));
  }, [token]);
  useEffect(() => {
    load();
    if (user.role !== "vendor") return;
    const timer = window.setInterval(load, 10000);
    return () => window.clearInterval(timer);
  }, [load, user.role]);

  async function run(path: string, body?: object, method = "POST") {
    setBusy(true); setError(""); setNotice("");
    try {
      await call(path, token, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setNotice("Saved.");
      load();
      return true;
    } catch (reason) {
      setError((reason as Error).message);
      return false;
    } finally { setBusy(false); }
  }

  const pages = user.role === "org_admin"
    ? [
      { id: "dashboard", label: "Dashboard" },
      { id: "employees", label: "Employees" },
      { id: "vendors", label: "Vendors" },
      { id: "finance-team", label: "Finance Team" },
      { id: "finance-services", label: "Finance Services" },
      { id: "rules", label: "Budgets & policies" },
      { id: "merchants", label: "Merchants" },
      { id: "ledger", label: "Ledger Explorer" },
    ]
    : user.role === "finance"
      ? [
        { id: "home", label: "Finance Dashboard" },
        { id: "services", label: "Company Payments" },
        { id: "subscriptions", label: "Subscriptions" },
        { id: "autopay", label: "AutoPay" },
        { id: "reminders", label: "Reminders" },
        { id: "budget", label: "Corporate Budget" },
        { id: "approvals", label: "Approvals" },
        { id: "history", label: "History" },
      ]
      : user.role === "employee"
        ? [
          { id: "wallet", label: "Wallet" },
          { id: "allowance", label: "Travel allowance" },
          { id: "places", label: "Places" },
          { id: "pay", label: "Scan and pay" },
          { id: "history", label: "History" },
        ]
        : user.role === "vendor"
          ? [
            { id: "dashboard", label: "Dashboard" },
            { id: "invoices", label: "Invoices" },
            { id: "history", label: "Payments" },
          ]
          : [];
  const org = data?.organization ?? user.organization_name ?? "";
  const roleLabel = user.role === "org_admin" ? "Administrator" : user.role === "finance" ? "Finance" : user.role === "vendor" ? "Vendor" : "Employee";

  return <Shell title={org} role={roleLabel} name={user.full_name} pages={pages} page={page} onPage={setPage} onLogout={onLogout}>
    {error && <Notice text={error} tone="bad" />}
    {notice && <Notice text={notice} tone="ok" />}
    {!data && !error && <p className="role-muted">Loading your workspace…</p>}
    {data && user.role === "org_admin" && <AdminPages page={page} data={data} busy={busy} run={run} token={token} onDone={(message) => { setNotice(message); load(); }} onError={setError} />}
    {data && user.role === "employee" && <EmployeePages page={page} onPage={setPage} data={data} token={token} busy={busy} onDone={(message) => { setNotice(message); load(); }} onError={setError} />}
    {data && user.role === "finance" && <FinanceHome page={page} data={data} busy={busy} run={run} token={token} onPage={setPage} onDone={(message) => { setNotice(message); load(); }} onError={setError} />}
    {data && user.role === "vendor" && <VendorPages page={page} data={data} busy={busy} run={run} />}
  </Shell>;
}

function AdminPages({ page, data, busy, run, token, onDone, onError }: {
  page: string; data: Workspace; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean>; token: string;
  onDone: (message: string) => void; onError: (message: string) => void;
}) {
  const users = data.users ?? [];
  const employees = users.filter((person) => person.role === "employee");
  const vendors = users.filter((person) => person.role === "vendor");
  const financeMembers = users.filter((person) => person.role === "finance");
  const merchants = data.merchants ?? [];
  const verified = merchants.filter((merchant) => merchant.status === "Verified").length;
  if (page === "employees") return <EmployeeAdmin employees={employees} busy={busy} run={run} />;
  if (page === "vendors") return <VendorAdmin vendors={vendors} busy={busy} run={run} />;
  if (page === "finance-team") return <FinanceAdmin financeMembers={financeMembers} busy={busy} run={run} />;
  if (page === "finance-services") return <FinanceServicesAdmin services={data.finance_services ?? []} busy={busy} run={run} />;
  // if (page === "rules") return <RuleEngine people={users.filter((person) => person.role === "employee" || person.role === "vendor")} merchants={merchants} busy={busy} run={run} />;
  if (page === "rules") return <RuleEngine people={users} merchants={merchants} policies={data.policies ?? []} busy={busy} token={token} onDone={onDone} />;
  if (page === "merchants") return <MerchantAdmin merchants={merchants} busy={busy} run={run} />;
  if (page === "ledger") return <LedgerAdmin data={data} />;
  const people = users.filter((person) => person.role !== "org_admin");
  const active = people.filter((person) => person.status === "Active").length;
  return <>
    <div className="role-head"><h1>Dashboard</h1>{data.organization && <span className="role-pill">{data.organization}</span>}</div>
    <p className="role-muted">Employees and merchants registered for this organization.</p>
    <Stats items={[
      ["Total users", String(people.length)],
      ["Employees", String(employees.length)],
      ["Verified merchants", `${verified} / ${merchants.length}`],
      ["Active users", String(active)],
      ["Disabled users", String(people.length - active)],
    ]} />
    <section className="role-card">
      <h2>People</h2>
      <table><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Status</th></tr></thead><tbody>
        {people.map((person) => <tr key={person.id}>
          <td>{person.name}</td>
          <td>{person.role}</td>
          <td>{person.email}</td>
          <td><span className={`role-badge ${person.status === "Active" ? "ok" : "off"}`}>{person.status}</span></td>
        </tr>)}
      </tbody></table>
    </section>
  </>;
}

function promptTemporaryPassword(label: string): string | null {
  const next = window.prompt(`Enter a new temporary password for ${label} (at least 12 characters):`);
  if (next === null) return null;
  const trimmed = next.trim();
  if (trimmed.length < 12) {
    window.alert("Password must be at least 12 characters.");
    return null;
  }
  return trimmed;
}

async function resetPersonPassword(
  person: { id: number; name: string; email: string },
  run: (path: string, body?: object, method?: string) => Promise<boolean>,
) {
  const password = promptTemporaryPassword(person.name);
  if (!password) return;
  if (!window.confirm(`Reset password for ${person.name} (${person.email})? Share the temporary password with them.`)) return;
  await run(`/users/${person.id}/password`, { password }, "POST");
}

function EmployeeAdmin({ employees, busy, run }: { employees: Person[]; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (await run("/employees", { full_name: values.get("name"), email: values.get("email"), password: values.get("password") })) {
      form.reset();
      setAdding(false);
    }
  }
  return <>
    <div className="role-head">
      <h1>Employees</h1>
      <button type="button" className={adding ? "role-ghost" : "role-primary"} disabled={busy} onClick={() => setAdding((open) => !open)}>
        {adding ? "Close" : "Add employee"}
      </button>
    </div>
    {adding && <section className="role-card role-card-add">
      <h2>Add employee</h2>
      <form className="role-form role-form-wide" onSubmit={add}>
        <label>Full name<input name="name" required minLength={2} /></label>
        <label>Email<input name="email" type="email" required /></label>
        <label>Temporary password<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
        <div className="role-actions">
          <button className="role-primary" disabled={busy}>Add employee</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
        </div>
      </form>
    </section>}
    <section className="role-card role-card-full">
      <h2>Employee list ({employees.length})</h2>
      {employees.length === 0 ? <p className="role-muted">No employees yet. Click Add employee to create the first one.</p> : (
        <div className="role-table-wrap">
          <table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th></th></tr></thead><tbody>
            {employees.map((person) => <tr key={person.id}>
              <td>{person.name}</td>
              <td>{person.email}</td>
              <td><span className={`role-badge ${person.status === "Active" ? "ok" : "off"}`}>{person.status}</span></td>
              <td className="role-row-actions">
                <button type="button" className="role-ghost" disabled={busy} onClick={() => void resetPersonPassword(person, run)}>Reset password</button>
                <button type="button" className="role-ghost" disabled={busy} onClick={() => run(`/users/${person.id}/access`, { is_active: person.status !== "Active" }, "PATCH")}>{person.status === "Active" ? "Disable" : "Enable"}</button>
              </td>
            </tr>)}
          </tbody></table>
        </div>
      )}
    </section>
  </>;
}

export function VendorAdmin({ vendors, busy, run }: { vendors: Person[]; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    const success = await run("/vendors", {
      full_name: values.get("name"),
      email,
      password,
    });
    if (success) {
      setCreatedCredentials({ email, password });
      form.reset();
      setAdding(false);
    }
  }

  return <>
    <div className="role-head">
      <h1>Vendors</h1>
      <button type="button" className={adding ? "role-ghost" : "role-primary"} disabled={busy} onClick={() => { setAdding((open) => !open); setCreatedCredentials(null); }}>
        {adding ? "Close" : "Add vendor"}
      </button>
    </div>
    <p className="role-muted">Only organization admins can create vendor accounts. Vendors sign in with the email and temporary password set here.</p>
    {createdCredentials && <section className="role-card" role="status">
      <div className="role-head"><h2>Share these sign-in details</h2><button type="button" className="role-ghost" onClick={() => setCreatedCredentials(null)}>Hide</button></div>
      <dl className="role-details">
        <div><dt>Login ID</dt><dd>{createdCredentials.email}</dd></div>
        <div><dt>Temporary password</dt><dd>{createdCredentials.password}</dd></div>
      </dl>
      <p className="role-muted">Share these credentials securely. An organization admin can reset the vendor password later.</p>
    </section>}
    {adding && <section className="role-card role-card-add">
      <h2>Add vendor account</h2>
      <form className="role-form role-form-wide" onSubmit={add}>
        <label>Vendor name<input name="name" required minLength={2} /></label>
        <label>Login ID (email)<input name="email" type="email" required /></label>
        <label>Temporary password<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
        <div className="role-actions">
          <button className="role-primary" disabled={busy}>Create vendor</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
        </div>
      </form>
    </section>}
    <section className="role-card role-card-full">
      <h2>Vendor accounts ({vendors.length})</h2>
      {vendors.length === 0 ? <p className="role-muted">No vendors yet. Add a vendor account to provide their sign-in details.</p> : (
        <div className="role-table-wrap">
          <table><thead><tr><th>Vendor ID</th><th>Name</th><th>Login ID</th><th>Status</th><th></th></tr></thead><tbody>
            {vendors.map((vendor) => <tr key={vendor.id}>
              <td>{vendor.id}</td>
              <td>{vendor.name}</td>
              <td>{vendor.email}</td>
              <td><span className={`role-badge ${vendor.status === "Active" ? "ok" : "off"}`}>{vendor.status}</span></td>
              <td className="role-row-actions">
                <button type="button" className="role-ghost" disabled={busy} onClick={() => void resetPersonPassword(vendor, run)}>Reset password</button>
                <button type="button" className="role-ghost" disabled={busy} onClick={() => run(`/users/${vendor.id}/access`, { is_active: vendor.status !== "Active" }, "PATCH")}>{vendor.status === "Active" ? "Disable" : "Enable"}</button>
              </td>
            </tr>)}
          </tbody></table>
        </div>
      )}
    </section>
  </>;
}

function FinanceAdmin({ financeMembers, busy, run }: { financeMembers: Person[]; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    if (await run("/finance-users", {
      full_name: values.get("name"),
      email,
      password,
    })) {
      setCreatedCredentials({ email, password });
      form.reset();
      setAdding(false);
    }
  }

  return <>
    <div className="role-head">
      <h1>Finance Team</h1>
      <button type="button" className={adding ? "role-ghost" : "role-primary"} disabled={busy} onClick={() => { setAdding((open) => !open); setCreatedCredentials(null); }}>
        {adding ? "Close" : "Add Finance member"}
      </button>
    </div>
    <p className="role-muted">Organization admins can add Finance members for this organization. Each new member gets the existing Finance dashboard and organization-scoped access. The platform-managed Finance account remains controlled by platform settings.</p>
    {createdCredentials && <section className="role-card" role="status">
      <div className="role-head"><h2>Share these sign-in details</h2><button type="button" className="role-ghost" onClick={() => setCreatedCredentials(null)}>Hide</button></div>
      <dl className="role-details">
        <div><dt>Login ID</dt><dd>{createdCredentials.email}</dd></div>
        <div><dt>Temporary password</dt><dd>{createdCredentials.password}</dd></div>
      </dl>
      <p className="role-muted">Share these credentials securely. An organization admin can reset the password later.</p>
    </section>}
    {adding && <section className="role-card role-card-add">
      <h2>Add Finance member</h2>
      <form className="role-form role-form-wide" onSubmit={add}>
        <label>Full name<input name="name" required minLength={2} /></label>
        <label>Login ID (email)<input name="email" type="email" required /></label>
        <label>Temporary password<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
        <div className="role-actions">
          <button className="role-primary" disabled={busy}>Create Finance account</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
        </div>
      </form>
    </section>}
    <section className="role-card role-card-full">
      <h2>Finance accounts ({financeMembers.length})</h2>
      {financeMembers.length === 0 ? <p className="role-muted">No Finance members yet. Add a member to grant access to the Finance dashboard.</p> : (
        <div className="role-table-wrap">
          <table><thead><tr><th>Name</th><th>Login ID</th><th>Status</th><th>Access</th></tr></thead><tbody>
            {financeMembers.map((member) => <tr key={member.id}>
              <td>{member.name}</td>
              <td>{member.email}</td>
              <td><span className={`role-badge ${member.status === "Active" ? "ok" : "off"}`}>{member.status}</span></td>
              <td className="role-row-actions">
                {member.credentials_immutable
                  ? <span className="role-muted">Platform managed</span>
                  : <>
                    <button type="button" className="role-ghost" disabled={busy} onClick={() => void resetPersonPassword(member, run)}>Reset password</button>
                    <button type="button" className="role-ghost" disabled={busy} onClick={() => run(`/users/${member.id}/access`, { is_active: member.status !== "Active" }, "PATCH")}>{member.status === "Active" ? "Disable" : "Enable"}</button>
                  </>}
              </td>
            </tr>)}
          </tbody></table>
        </div>
      )}
    </section>
  </>;
}

// function RuleEngine({ people, merchants, busy, run }: {
//   people: Person[]; merchants: MerchantRow[]; busy: boolean;
//   run: (path: string, body?: object, method?: string) => Promise<boolean>;
// }) {
//   const verified = merchants.filter((merchant) => merchant.status === "Verified");
//   async function add(event: FormEvent<HTMLFormElement>) {
//     event.preventDefault();
//     const form = event.currentTarget;
//     const values = new FormData(form);
//     const beneficiaryIds = people.map((person) => person.id);
//     const selected = verified.filter((merchant) => values.getAll("merchants").includes(merchant.code));
//     const ok = await run("/policies", {
//       name: values.get("name"),
//       beneficiary_ids: beneficiaryIds,
//       beneficiary_id: beneficiaryIds[0],
//       merchant_ids: selected.map((merchant) => merchant.code),
//       blocked_merchant_ids: [],
//       allowed_mcc: [...new Set(selected.map((merchant) => merchant.mcc).filter(Boolean))],
//       budget: values.get("budget"),
//       max_transaction: values.get("budget"),
//       total_per_employee_cap: values.get("budget"),
//       valid_from: new Date(`${values.get("from")}T00:00:00+05:30`).toISOString(),
//       valid_until: new Date(`${values.get("until")}T23:59:59+05:30`).toISOString(),
//       milestone_required: false,
//       events_required: false,
//       required_events: [],
//       auto_return_on_expiry: true,
//       timezone: "Asia/Kolkata",
//       weekly_window: null,
//       geofence: null,
//     });
//     if (ok) form.reset();
//   }
//   const today = new Date().toISOString().slice(0, 10);
//   return <>
//     <h1>Rule Engine</h1>
//     <section className="role-card"><h2>New policy</h2>
//       <form className="role-form role-form-wide" onSubmit={add}>
//         <label>Name<input name="name" required minLength={2} /></label>
//         <label>Total / employee cap (₹)<input name="budget" type="number" min="0.01" step="0.01" required /></label>
//         <label>Valid from<input name="from" type="date" required defaultValue={today} /></label>
//         <label>Valid until<input name="until" type="date" required /></label>
//         <fieldset><legend>Allowed merchants (WHERE)</legend>
//           {verified.length === 0 ? <p className="role-muted">Verify a merchant before an employee policy can use it.</p> : verified.map((merchant) => <label key={merchant.id} className="role-check"><input type="checkbox" name="merchants" value={merchant.code} />{merchant.name} · {merchant.code}</label>)}
//         </fieldset>
//         <button className="role-primary" disabled={busy}>Submit policy</button>
//       </form>
//     </section>
//   </>;
// }

/* ===================== Budgets & policies (E-Rupee style) ===================== */
const POLICY_DAYS: [string, string][] = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const POLICY_TZ = "Asia/Kolkata";

const RULE_GROUPS: { key: string; tab: string; label: string; summary: string; checks: [string, string, string][]; notes: string[] }[] = [
  { key: "who", tab: "Who", label: "WHO · Identity", summary: "The payer, their allocation and the merchant must all be valid.",
    checks: [
      ["Organization is active", "ORG_SUSPENDED", "Always"],
      ["Account is enabled", "ACCOUNT_DISABLED", "Always"],
      ["Payer is the policy beneficiary", "WRONG_BENEFICIARY", "Always"],
      ["Allocation belongs to this policy", "ALLOCATION_POLICY_MISMATCH", "Always"],
      ["Merchant is verified", "MERCHANT_NOT_VERIFIED", "Always"],
    ], notes: ["Only the employees chosen in the policy can spend from it."] },
  { key: "where", tab: "Where", label: "WHERE · Merchants & categories", summary: "The merchant must be allowed by merchant list or category (MCC).",
    checks: [
      ["Merchant is not blocked", "MERCHANT_BLOCKED", "Always"],
      ["Merchant or its category is on the allow-list", "CATEGORY_NOT_ALLOWED", "Always"],
      ["Device is inside the geofence", "GEOFENCE_OUTSIDE", "If geofence is set"],
    ], notes: ["A merchant added by name is allowed even if its category is not selected."] },
  { key: "when", tab: "When", label: "WHEN · Dates & spending hours", summary: "Payments must fall inside the validity dates and spending hours.",
    checks: [
      ["Policy is active", "POLICY_INACTIVE", "Always"],
      ["Inside validity dates", "OUTSIDE_VALIDITY", "Always"],
      ["Allocation not expired or revoked", "ALLOCATION_EXPIRED", "Always"],
      ["Inside weekly spending hours", "OUTSIDE_SPENDING_HOURS", "If hours are set"],
    ], notes: ["Unspent allocation funds return automatically at expiry."] },
  { key: "limits", tab: "Limits", label: "LIMITS · Amounts", summary: "The amount must be within the per-payment and total budget.",
    checks: [
      ["Within per-payment limit", "CAP_EXCEEDED", "Always"],
      ["Within total budget", "TOTAL_LIMIT_EXCEEDED", "Always"],
      ["Allocation has enough balance", "INSUFFICIENT_FUNDS", "Always"],
    ], notes: [] },
];

const POLICY_STEPS: { id: string; label: string; fields: string[] }[] = [
  { id: "details", label: "Details", fields: ["name"] },
  { id: "who", label: "Who", fields: ["beneficiaryIds"] },
  { id: "where", label: "Where", fields: ["where"] },
  { id: "when", label: "When", fields: ["validFrom", "validUntil", "window"] },
  { id: "limits", label: "Limits", fields: ["budget", "perTransaction"] },
];

type PolicyForm = {
  name: string; beneficiaryIds: number[]; mccs: string[]; merchantCodes: string[];
  validFrom: string; validUntil: string;
  window: { enabled: boolean; days: string[]; start: string; end: string };
  autoRefund: boolean; budget: string; perTransaction: string;
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const inDays = (days: number, time: string) => {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${time}`;
};
const blankPolicyForm = (): PolicyForm => ({
  name: "", beneficiaryIds: [], mccs: [], merchantCodes: [],
  validFrom: inDays(0, "00:00"), validUntil: inDays(30, "23:59"),
  window: { enabled: false, days: ["mon", "tue", "wed", "thu", "fri"], start: "08:00", end: "20:00" },
  autoRefund: true, budget: "", perTransaction: "",
});
const toggleIn = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
const shortDate = (value?: string | null) => value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const initialsOf = (name: string) => name.split(/\s+/).map((word) => word[0] ?? "").join("").slice(0, 2).toUpperCase();

function validatePolicy(form: PolicyForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.name.trim().length < 2) errors.name = "Enter a policy name (at least 2 characters).";
  if (form.beneficiaryIds.length === 0) errors.beneficiaryIds = "Choose at least one employee.";
  if (form.mccs.length === 0 && form.merchantCodes.length === 0) errors.where = "Allow at least one category or merchant.";
  if (!form.validFrom) errors.validFrom = "Choose a start date and time.";
  if (!form.validUntil) errors.validUntil = "Choose an end date and time.";
  if (form.validFrom && form.validUntil && form.validUntil <= form.validFrom) errors.validUntil = "End must be after the start.";
  if (form.window.enabled && form.window.days.length === 0) errors.window = "Pick at least one day.";
  const budget = Number(form.budget);
  if (!(budget > 0)) errors.budget = "Enter a total budget greater than 0.";
  if (form.perTransaction && !(Number(form.perTransaction) > 0)) errors.perTransaction = "Enter an amount greater than 0.";
  else if (form.perTransaction && budget > 0 && Number(form.perTransaction) > budget) errors.perTransaction = "Per-payment limit cannot exceed the total budget.";
  return errors;
}

function PolicyChip({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return <label className={`pol-chip${checked ? " on" : ""}`}><input type="checkbox" checked={checked} onChange={onChange} />{children}</label>;
}

function PolicySwitch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`pol-switch${checked ? " on" : ""}`} onClick={() => onChange(!checked)}><span /></button>;
}

function PolicyDrawer({ open, title, subtitle, onClose, footer, children }: {
  open: boolean; title: string; subtitle?: string; onClose: () => void; footer: ReactNode; children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return <div className="pol-drawer-wrap">
    <button type="button" className="pol-backdrop" aria-label="Close" onClick={onClose} />
    <aside className="pol-drawer" role="dialog" aria-modal="true" aria-label={title}>
      <header className="pol-drawer-head">
        <div><h2>{title}</h2>{subtitle && <p className="role-muted">{subtitle}</p>}</div>
        <button type="button" className="role-ghost" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="pol-drawer-body">{children}</div>
      <footer className="pol-drawer-foot">{footer}</footer>
    </aside>
  </div>;
}

function RuleEngine({ people, merchants, policies, busy, token, onDone }: {
  people: Person[]; merchants: MerchantRow[]; policies: PolicyRow[]; busy: boolean; token: string;
  onDone: (message: string) => void;
}) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ruleTab, setRuleTab] = useState("who");
  const [editor, setEditor] = useState<{ form: PolicyForm; errors: Record<string, string>; step: string; serverError: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const employees = people.filter((person) => person.role === "employee");
  const verified = merchants.filter((merchant) => merchant.status === "Verified");
  const mccOptions = [...new Map(verified.filter((merchant) => merchant.mcc).map((merchant) => [merchant.mcc as string, merchant.category_label || merchant.category || "Category"])).entries()];
  const personName = (id: number) => people.find((person) => person.id === id)?.name ?? `User ${id}`;
  const merchantName = (code: string) => merchants.find((merchant) => merchant.code === code)?.name ?? code;
  const mccLabel = (code: string) => mccOptions.find(([value]) => value === code)?.[1]
    ?? merchants.find((merchant) => merchant.mcc === code)?.category_label ?? "Category";

  const nowMs = Date.now();
  const displayStatus = (policy: PolicyRow) =>
    policy.status === "active" && policy.valid_until && new Date(policy.valid_until).getTime() <= nowMs ? "ended" : policy.status;
  const activeCount = policies.filter((policy) => displayStatus(policy) === "active").length;
  const pendingCount = policies.filter((policy) => policy.status === "pending").length;
  const group = RULE_GROUPS.find((item) => item.key === ruleTab);
  const checkCount = RULE_GROUPS.reduce((total, item) => total + item.checks.length, 0);

  const openEditor = () => setEditor({ form: blankPolicyForm(), errors: {}, step: "details", serverError: "" });
  const closeEditor = useCallback(() => setEditor(null), []);
  const setField = <K extends keyof PolicyForm>(field: K, value: PolicyForm[K]) =>
    setEditor((current) => current && { ...current, form: { ...current.form, [field]: value }, errors: { ...current.errors, [field]: "" }, serverError: "" });
  const setWindow = (patch: Partial<PolicyForm["window"]>) =>
    setEditor((current) => current && { ...current, form: { ...current.form, window: { ...current.form.window, ...patch } }, errors: { ...current.errors, window: "" } });
  const setStep = (step: string) => setEditor((current) => current && { ...current, step });

  async function savePolicy(event: FormEvent) {
    event.preventDefault();
    if (!editor || saving || busy) return;
    const errors = validatePolicy(editor.form);
    if (Object.keys(errors).length > 0) {
      const firstStep = POLICY_STEPS.find((step) => step.fields.some((field) => errors[field]));
      setEditor({ ...editor, errors, step: firstStep?.id ?? editor.step, serverError: "Please fix the highlighted steps." });
      return;
    }
    const f = editor.form;
    const toIso = (local: string) => new Date(`${local}:00+05:30`).toISOString();
    setSaving(true);
    try {
      await call("/policies", token, {
        method: "POST",
        body: JSON.stringify({
          name: f.name.trim(),
          beneficiary_ids: f.beneficiaryIds,
          merchant_ids: f.merchantCodes,
          blocked_merchant_ids: [],
          allowed_mcc: f.mccs,
          budget: f.budget,
          max_transaction: f.perTransaction || f.budget,
          total_per_employee_cap: f.budget,
          valid_from: toIso(f.validFrom),
          valid_until: toIso(f.validUntil),
          milestone_required: false,
          events_required: false,
          required_events: [],
          auto_return_on_expiry: f.autoRefund,
          timezone: POLICY_TZ,
          weekly_window: f.window.enabled ? { timezone: POLICY_TZ, days: f.window.days, start: f.window.start, end: f.window.end } : null,
          geofence: null,
        }),
      });
      setEditor(null);
      onDone(`${f.name.trim()} submitted. It becomes active once Finance approves it.`);
    } catch (reason) {
      setEditor((current) => current && { ...current, serverError: (reason as Error).message });
    } finally { setSaving(false); }
  }

  const form = editor?.form;
  const errors = editor?.errors ?? {};
  const stepIndex = editor ? POLICY_STEPS.findIndex((step) => step.id === editor.step) : 0;
  const fieldError = (name: string) => errors[name] ? <p className="pol-error">{errors[name]}</p> : null;

  return <>
    <div className="role-head">
      <div><h1>Budgets &amp; policies</h1><p className="role-muted">WHO · WHERE · WHEN rules. Every payment is checked against them on the server.</p></div>
      <button type="button" className="role-primary" onClick={openEditor} disabled={busy}>+ New Policy</button>
    </div>

    <Stats items={[["Total policies", String(policies.length)], ["Active", String(activeCount)], ["Awaiting Finance", String(pendingCount)]]} />

    <section className={`role-card pol-rules${rulesOpen ? " open" : ""}`}>
      <button type="button" className="pol-rules-toggle" aria-expanded={rulesOpen} onClick={() => setRulesOpen(!rulesOpen)}>
        <span><strong>How every payment is checked</strong><small>{RULE_GROUPS.length} rule groups · {checkCount} checks, each with its own decline code</small></span>
        <span className="pol-chevron" aria-hidden="true">▾</span>
      </button>
      {rulesOpen && group && <div className="pol-rules-body">
        <div className="pol-seg" role="tablist" aria-label="Rule groups">
          {RULE_GROUPS.map((item) => <button key={item.key} type="button" role="tab" aria-selected={ruleTab === item.key} className={ruleTab === item.key ? "active" : ""} onClick={() => setRuleTab(item.key)}>{item.tab}</button>)}
        </div>
        <h3>{group.label}</h3>
        <p className="role-muted">{group.summary}</p>
        <ul className="pol-checks">
          {group.checks.map(([label, code, whenText]) => <li key={code}><span>✓ {label}</span><code>{code}</code><em className={whenText === "Always" ? "always" : ""}>{whenText}</em></li>)}
        </ul>
        {group.notes.map((note) => <p key={note} className="role-muted pol-note">{note}</p>)}
      </div>}
    </section>

    <div className="pol-section-head"><h2>Policies <span className="pol-count">{policies.length}</span></h2></div>

    {policies.length === 0 ? (
      <section className="role-card pol-empty">
        <h3>No policies yet</h3>
        <p className="role-muted">Create a policy to decide who can spend, where, and when.</p>
        <button type="button" className="role-primary" onClick={openEditor} disabled={busy}>+ New Policy</button>
      </section>
    ) : <div className="pol-list">
      {policies.map((policy) => {
        const status = displayStatus(policy);
        const badge = status === "active" ? "ok" : status === "pending" ? "wait" : "off";
        const ids = policy.beneficiary_ids?.length ? policy.beneficiary_ids : policy.beneficiary_id ? [policy.beneficiary_id] : [];
        const window = policy.weekly_window;
        const perPayment = Number(policy.max_transaction);
        return <article key={policy.id} className="pol-card">
          <header className="pol-card-head">
            <div><h3>{policy.name}</h3><p className="role-muted">POL-{policy.id}{policy.milestone_required ? " · Vendor milestone" : ""}</p></div>
            <div className="pol-card-badges">
              <span className={`role-badge ${policy.status === "pending" ? "wait" : "ok"}`}>{policy.status === "pending" ? "Pending Finance" : "Finance approved"}</span>
              <span className={`role-badge ${badge}`}>{status === "pending" ? "Inactive" : status.charAt(0).toUpperCase() + status.slice(1)}</span>
            </div>
          </header>
          <div className="pol-rows">
            <div className="pol-row"><span className="pol-row-label">Who</span>
              <div className="pol-people">{ids.length === 0 ? <span className="role-muted">—</span> : ids.map((id) => <span key={id} className="pol-person"><b>{initialsOf(personName(id))}</b>{personName(id)}</span>)}</div></div>
            <div className="pol-row"><span className="pol-row-label">Where</span>
              <div className="pol-tags">
                {policy.allowed_mcc.map((code) => <span key={code} className="pol-tag">{code} · {mccLabel(code)}</span>)}
                {policy.merchant_ids.map((code) => <span key={code} className="pol-tag green">+ {merchantName(code)}</span>)}
                {policy.allowed_mcc.length === 0 && policy.merchant_ids.length === 0 && <span className="role-muted">{policy.milestone_required ? "Escrow – released on invoice approval" : "—"}</span>}
              </div></div>
            <div className="pol-row"><span className="pol-row-label">When</span>
              <div><strong>{shortDate(policy.valid_from)} → {shortDate(policy.valid_until)}</strong>
                <small className="pol-sub">{window?.days?.length ? `${window.start}–${window.end}, ${window.days.length === 7 ? "every day" : window.days.map((d) => d.charAt(0).toUpperCase() + d.slice(1, 3)).join(" ")}` : "Any time"}{policy.auto_return_on_expiry === false ? "" : " · refunds on end"}</small></div></div>
            <div className="pol-row"><span className="pol-row-label">Limits</span>
              <div><strong>{money(policy.budget)} total</strong>
                <small className="pol-sub">{perPayment > 0 ? `${money(policy.max_transaction)} / payment` : "No per-payment limit"} · {money(policy.budget_remaining)} remaining</small></div></div>
          </div>
        </article>;
      })}
    </div>}

    <PolicyDrawer
      open={Boolean(editor)} title="New Policy" subtitle="Define who can spend, where, and when. Finance approves it before funds can be allocated."
      onClose={closeEditor}
      footer={editor && <>
        <span className="role-muted">Step {stepIndex + 1} of {POLICY_STEPS.length}</span>
        <div className="pol-foot-actions">
          <button type="button" className="role-ghost" disabled={stepIndex === 0} onClick={() => setStep(POLICY_STEPS[stepIndex - 1].id)}>Back</button>
          {stepIndex < POLICY_STEPS.length - 1 && <button type="button" className="role-ghost" onClick={() => setStep(POLICY_STEPS[stepIndex + 1].id)}>Next</button>}
          <button type="submit" form="policy-form" className="role-primary" disabled={saving || busy}>{saving ? "Saving…" : "Create Policy"}</button>
        </div>
      </>}
    >
      {editor && form && <form id="policy-form" className="pol-form role-form" onSubmit={savePolicy} noValidate>
        <nav className="pol-steps" aria-label="Policy sections">
          {POLICY_STEPS.map((step, index) => {
            const hasError = step.fields.some((field) => errors[field]);
            return <button key={step.id} type="button" className={`${editor.step === step.id ? "active" : ""}${hasError ? " has-error" : ""}`} aria-current={editor.step === step.id ? "step" : undefined} onClick={() => setStep(step.id)}>
              <b>{hasError ? "!" : index + 1}</b><span>{step.label}</span>
            </button>;
          })}
        </nav>
        {editor.serverError && <p className="role-alert bad" role="alert">{editor.serverError}</p>}

        {editor.step === "details" && <>
          <h3>Policy details</h3>
          <label>Policy name<input value={form.name} maxLength={80} autoFocus placeholder="e.g. Official Travel – Bengaluru" onChange={(event) => setField("name", event.target.value)} /></label>
          {fieldError("name")}
        </>}

        {editor.step === "who" && <>
          <h3>Who can spend</h3>
          {employees.length === 0 ? <p className="role-muted">Add employees first.</p> : <div className="pol-chips">
            {employees.map((person) => <PolicyChip key={person.id} checked={form.beneficiaryIds.includes(person.id)} onChange={() => setField("beneficiaryIds", toggleIn(form.beneficiaryIds, person.id))}>
              {person.name} <small>{person.email}</small>{person.status !== "Active" && " · disabled"}
            </PolicyChip>)}
          </div>}
          {fieldError("beneficiaryIds")}
        </>}

        {editor.step === "where" && <>
          <h3>Where funds can be spent</h3>
          <p className="pol-label">Permitted categories</p>
          {mccOptions.length === 0 ? <p className="role-muted">No verified merchants yet — verify a merchant to see categories.</p> : <div className="pol-chips">
            {mccOptions.map(([code, label]) => <PolicyChip key={code} checked={form.mccs.includes(code)} onChange={() => setField("mccs", toggleIn(form.mccs, code))}>{label} <small>{code}</small></PolicyChip>)}
          </div>}
          <p className="pol-label">Also allow specific merchants</p>
          <p className="role-muted">Allowed even outside the categories; every other rule still applies.</p>
          <div className="pol-chips">
            {verified.map((merchant) => <PolicyChip key={merchant.id} checked={form.merchantCodes.includes(merchant.code)} onChange={() => setField("merchantCodes", toggleIn(form.merchantCodes, merchant.code))}>{merchant.name} <small>{merchant.code}</small></PolicyChip>)}
            {verified.length === 0 && <span className="role-muted">No verified merchants yet.</span>}
          </div>
          {fieldError("where")}
        </>}

        {editor.step === "when" && <>
          <h3>When funds can be spent</h3>
          <div className="pol-grid">
            <div><label>Starts ({POLICY_TZ})<input type="datetime-local" value={form.validFrom} onChange={(event) => setField("validFrom", event.target.value)} /></label>{fieldError("validFrom")}</div>
            <div><label>Ends ({POLICY_TZ})<input type="datetime-local" value={form.validUntil} onChange={(event) => setField("validUntil", event.target.value)} /></label>{fieldError("validUntil")}</div>
          </div>
          <div className="pol-toggle-row">
            <div><strong>Spending hours</strong><p className="role-muted">Only allow payments on chosen days and hours.</p></div>
            <PolicySwitch checked={form.window.enabled} label="Spending hours" onChange={(value) => setWindow({ enabled: value })} />
          </div>
          {form.window.enabled && <div className="pol-window">
            <div className="pol-days">
              {POLICY_DAYS.map(([day, label]) => <button key={day} type="button" className={form.window.days.includes(day) ? "on" : ""} aria-pressed={form.window.days.includes(day)} onClick={() => setWindow({ days: POLICY_DAYS.map(([d]) => d).filter((d) => (d === day ? !form.window.days.includes(d) : form.window.days.includes(d))) })}>{label}</button>)}
            </div>
            <div className="pol-time">
              <input type="time" aria-label="From" value={form.window.start} onChange={(event) => setWindow({ start: event.target.value })} />
              <span className="role-muted">to</span>
              <input type="time" aria-label="Until" value={form.window.end} onChange={(event) => setWindow({ end: event.target.value })} />
            </div>
          </div>}
          {fieldError("window")}
          <div className="pol-toggle-row">
            <div><strong>Refund when the policy ends</strong><p className="role-muted">Return unspent funds of this policy's allocations when the policy ends.</p></div>
            <PolicySwitch checked={form.autoRefund} label="Refund when the policy ends" onChange={(value) => setField("autoRefund", value)} />
          </div>
        </>}

        {editor.step === "limits" && <>
          <h3>Spending limits</h3>
          <label>Total budget per employee (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="30000" value={form.budget} onChange={(event) => setField("budget", event.target.value)} /></label>
          {fieldError("budget")}
          <label>Per payment (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="Same as total budget" value={form.perTransaction} onChange={(event) => setField("perTransaction", event.target.value)} /></label>
          {fieldError("perTransaction")}
        </>}
      </form>}
    </PolicyDrawer>
  </>;
}

function MerchantAdmin({ merchants, busy, run }: {
  merchants: MerchantRow[]; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const filtered = merchants.filter((merchant) => {
    if (categoryFilter && merchant.category !== categoryFilter) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return [merchant.name, merchant.code, merchant.city, merchant.address, merchant.category_label]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const mcc = String(values.get("mcc") || "").trim();
    if (await run("/merchants", {
      merchant_code: values.get("code"),
      name: values.get("name"),
      category: values.get("category"),
      mcc: mcc || null,
      city: values.get("city") || null,
      pin_code: values.get("pin_code") || null,
      address: values.get("address") || null,
      upi_vpa: values.get("upi_vpa") || null,
      latitude: null,
      longitude: null,
      payment_provider: null,
      provider_merchant_id: null,
      idempotency_key: `ui-${Date.now()}`,
    })) form.reset();
  }
  async function statusAction(merchantId: number, action: string) {
    await run(`/merchants/${merchantId}/status`, { action }, "PATCH");
  }
  return <>
    <h1>Merchants</h1>
    <p className="role-muted">Bengaluru travel registry for hotels, lodges, airlines and cabs. Provider MIDs stay empty until known. MCC values are reference-only until a payment channel confirms them.</p>
    <Stats items={[
      ["Registered", String(merchants.length)],
      ["Payable", String(merchants.filter((merchant) => merchant.payable).length)],
      ["Pending", String(merchants.filter((merchant) => merchant.verification_status === "PENDING_VERIFICATION" || merchant.company_approval === "PENDING").length)],
      ["Suspended", String(merchants.filter((merchant) => merchant.company_approval === "SUSPENDED").length)],
    ]} />
    <section className="role-card"><h2>Search registry</h2>
      <form className="role-form role-form-wide" onSubmit={(event) => event.preventDefault()}>
        <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, code, city…" /></label>
        <label>Category<select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All</option><option value="hotels">Hotels</option><option value="lodges">Lodges</option><option value="airlines">Airlines</option><option value="cabs">Cabs</option><option value="other">Other</option></select></label>
      </form>
      <div className="role-table-scroll" tabIndex={0} role="region" aria-label="Merchant registry">
        {filtered.length === 0 ? <p className="role-muted">No merchants match.</p> : <table><thead><tr><th>Name</th><th>Category</th><th>Code</th><th>Ref MCC</th><th>Status</th><th></th></tr></thead><tbody>
          {filtered.map((merchant) => <tr key={merchant.id}>
            <td>{merchant.name}<small className="role-muted">{merchant.city || merchant.location}</small></td>
            <td>{merchant.category_label || merchant.category}</td>
            <td>{merchant.code}</td>
            <td>{merchant.mcc || "—"}{!merchant.mcc_channel_verified && merchant.mcc ? " · ref" : ""}</td>
            <td><span className={`role-badge ${merchant.payable ? "ok" : merchant.company_approval === "SUSPENDED" ? "off" : "wait"}`}>{merchant.status}</span></td>
            <td className="role-actions">
              {merchant.company_approval === "SUSPENDED" ? (
                <button type="button" className="role-primary" disabled={busy} onClick={() => void statusAction(merchant.id, "activate")}>Reactivate</button>
              ) : merchant.company_approval === "APPROVED" && merchant.verification_status === "VERIFIED" ? (
                <button type="button" className="role-ghost" disabled={busy} onClick={() => void statusAction(merchant.id, "suspend")}>Suspend</button>
              ) : (
                <span className="role-muted">Awaiting Finance review</span>
              )}
            </td>
          </tr>)}
        </tbody></table>}
      </div>
    </section>
    <section className="role-card"><h2>Register merchant</h2>
      <p className="role-muted">Starts Pending. Creates a simulated receiving account. UPI VPA is for lookup only — never starts a real UPI payment.</p>
      <form className="role-form role-form-wide" onSubmit={add}>
        <label>Internal code<input name="code" required placeholder="LDG-…" /></label>
        <label>Name<input name="name" required minLength={2} /></label>
        <label>Category<select name="category" defaultValue="lodges"><option value="lodges">Lodges</option><option value="hotels">Hotels</option><option value="airlines">Airlines</option><option value="cabs">Cabs</option><option value="other">Other</option></select></label>
        <label>Reference MCC (optional)<input name="mcc" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="7011 for lodging" /></label>
        <label>City<input name="city" placeholder="Bengaluru" /></label>
        <label>PIN code<input name="pin_code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="560001" /></label>
        <label>Address<input name="address" /></label>
        <label>UPI VPA (optional)<input name="upi_vpa" placeholder="merchant@upi" /></label>
        <button className="role-primary" disabled={busy}>Add merchant</button>
      </form>
    </section>
  </>;
}

function LedgerAdmin({ data }: { data: Workspace }) {
  return <>
    <h1>Ledger Explorer</h1>
    <section className="role-card"><h2>Transactions</h2>
      <TxTable rows={data.transactions ?? []} />
    </section>
    <section className="role-card"><h2>Audit</h2>
      {(data.audit ?? []).length === 0 ? <p className="role-muted">No audit events yet.</p> : <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th></tr></thead><tbody>
        {data.audit!.map((row) => <tr key={row.id}><td>{when(row.created_at)}</td><td>{row.actor}</td><td>{row.action.split(".").join(" · ")}</td><td>{row.object_type} {row.object_id}</td></tr>)}
      </tbody></table>}
    </section>
  </>;
}

function accountLabel(value: string) {
  if (value.startsWith("merchant:")) return value.slice("merchant:".length);
  if (value.startsWith("token:")) return "Your allocation";
  if (value.startsWith("employee:")) return "Your wallet";
  if (value.startsWith("vendor:")) return "Vendor escrow";
  if (value === "treasury") return "Company wallet";
  return value;
}

const PURPOSE_DENIALS = new Set([
  "CATEGORY_NOT_ALLOWED", "MERCHANT_UNKNOWN", "WRONG_BENEFICIARY",
  "PURPOSE_RESTRICTED", "ORG_SUSPENDED", "ACCOUNT_DISABLED",
  "Merchant is not on the approved list.", "Merchant category is not authorized.",
]);

function TxTable({ rows, onReview }: { rows: Tx[]; onReview?: (row: Tx) => void }) {
  if (rows.length === 0) return <p className="role-muted">No records yet.</p>;
  return <div className="role-table-scroll" tabIndex={0} role="region" aria-label="Transactions">
    <table><thead><tr><th>Type</th><th>Amount</th><th>Flow</th><th>Result</th><th>When</th></tr></thead><tbody>
      {rows.map((row) => {
        const canReview = onReview && row.kind === "payment_attempt" && row.status === "rejected" && !PURPOSE_DENIALS.has(row.reason ?? "");
        return <tr key={row.id}><td>{row.kind.replace(/_/g, " ")}</td><td>{money(row.amount)}</td><td>{accountLabel(row.from_account)} → {accountLabel(row.to_account)}</td><td><span className={`role-badge ${row.status === "settled" ? "ok" : "off"}`}>{row.status}</span>{row.reason && <small>{PURPOSE_DENIALS.has(row.reason) ? `${row.reason} · purpose locked` : row.reason}</small>}{canReview && <button type="button" className="role-ghost" onClick={() => onReview(row)}>Request review</button>}</td><td>{when(row.created_at)}</td></tr>;
      })}
    </tbody></table>
  </div>;
}

function categoryLabel(merchant: MerchantRow) {
  if (merchant.category_label) return merchant.category_label;
  if (merchant.category === "lodges") return "Lodges";
  if (merchant.category === "hotels") return "Hotels";
  if (merchant.category === "airlines") return "Airlines";
  if (merchant.category === "cabs") return "Cabs";
  return merchant.mcc === "4511" ? "Airlines" : merchant.mcc === "7011" ? "Hotels" : merchant.mcc === "4121" ? "Cabs" : "Other";
}

function locationLabel(merchant: MerchantRow) {
  return merchant.location?.trim() || "Other";
}

function MerchantFilters({
  categories, locations, merchants, category, location, merchantCode, search,
  onCategory, onLocation, onMerchant, onSearch, onClear,
}: {
  categories: string[]; locations: string[]; merchants: MerchantRow[];
  category: string; location: string; merchantCode: string; search: string;
  onCategory: (value: string) => void; onLocation: (value: string) => void;
  onMerchant: (value: string) => void; onSearch: (value: string) => void; onClear: () => void;
}) {
  const active = category || location || merchantCode || search.trim();
  return <section className="role-card role-filters">
    <div className="role-head" style={{ marginBottom: 4 }}>
      <div><h2 style={{ margin: 0 }}>Filters</h2><p className="role-muted">Narrow by category, location, or merchant name.</p></div>
      {active ? <button type="button" className="role-ghost" onClick={onClear}>Clear filters</button> : null}
    </div>
    <div className="role-filter-grid">
      <label>Category
        <select value={category} onChange={(event) => onCategory(event.target.value)}>
          <option value="">All categories</option>
          {categories.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label>Location
        <select value={location} onChange={(event) => onLocation(event.target.value)}>
          <option value="">All locations</option>
          {locations.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label>Merchant
        <select value={merchantCode} onChange={(event) => onMerchant(event.target.value)}>
          <option value="">All merchants</option>
          {merchants.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
        </select>
      </label>
      <label>Search
        <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Type a merchant or place" />
      </label>
    </div>
  </section>;
}

function AllowedMerchantMap({ merchants, selected, onSelect }: {
  merchants: MerchantRow[];
  selected: string;
  onSelect: (merchant: MerchantRow) => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let map: { remove: () => void } | null = null;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !host.current) return;
      const pins = merchants.filter((merchant) => merchant.lat != null && merchant.lng != null);
      const center: [number, number] = pins[0]
        ? [Number(pins[0].lat), Number(pins[0].lng)]
        : [12.9716, 77.5946];
      const next = L.map(host.current, { zoomControl: true, attributionControl: true }).setView(center, 11);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap",
      }).addTo(next);
      const bounds: [number, number][] = [];
      pins.forEach((merchant) => {
        const latlng: [number, number] = [Number(merchant.lat), Number(merchant.lng)];
        bounds.push(latlng);
        const marker = L.circleMarker(latlng, {
          radius: merchant.code === selected ? 10 : 8,
          color: "#2457e6",
          weight: 2,
          fillColor: merchant.code === selected ? "#2457e6" : "#93b0ff",
          fillOpacity: 0.9,
        }).addTo(next);
        marker.bindPopup(`<strong>${merchant.name}</strong><br>${categoryLabel(merchant)} · ${locationLabel(merchant)}`);
        marker.on("click", () => onSelect(merchant));
      });
      if (bounds.length > 1) next.fitBounds(bounds as [number, number][], { padding: [28, 28] });
      map = next;
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [merchants, selected, onSelect]);
  if (merchants.length === 0) return <p className="role-muted">No map pins yet. Your admin has not allowed any merchants for your allocation.</p>;
  return <div className="role-map" ref={host} role="img" aria-label="Map of merchants you can pay" />;
}

// function QrScanner({ onCode, onError }: { onCode: (value: string) => void; onError: (message: string) => void }) {
//   const onCodeRef = useRef(onCode);
//   const onErrorRef = useRef(onError);
//   onCodeRef.current = onCode;
//   onErrorRef.current = onError;
//   useEffect(() => {
//     let stopped = false;
//     let scanner: { stop: () => Promise<void>; isScanning: boolean; clear: () => void } | null = null;
//     import("html5-qrcode").then(({ Html5Qrcode }) => {
//       if (stopped) return;
//       const next = new Html5Qrcode("employee-qr-reader", false);
//       scanner = next;
//       return next.start({ facingMode: "environment" }, { fps: 8, qrbox: { width: 220, height: 220 } }, (text) => {
//         if (stopped) return;
//         stopped = true;
//         next.stop().catch(() => {}).finally(() => onCodeRef.current(text));
//       }, () => {});
//     }).catch(() => onErrorRef.current("Camera scanning needs this page on localhost and permission to use the camera. Choose an allowed merchant instead."));
//     return () => {
//       stopped = true;
//       if (scanner?.isScanning) scanner.stop().then(() => scanner?.clear()).catch(() => {});
//     };
//   }, []);
//   return <div id="employee-qr-reader" className="role-qr-reader" />;
// }

function QrScanner({
  onCode,
  onError,
}: {
  onCode: (value: string) => void;
  onError: (message: string) => void;
}) {
  const onCodeRef = useRef(onCode);
  const onErrorRef = useRef(onError);

  onCodeRef.current = onCode;
  onErrorRef.current = onError;

  useEffect(() => {
    let stopped = false;
    let scanner: any = null;

    async function startScanner() {
      try {
        // Check whether the browser supports secure camera access
        if (!window.isSecureContext ||
            !navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Camera access requires HTTPS. Open this ERP using localhost during development or an HTTPS website."
          );
        }

        const { Html5Qrcode } = await import("html5-qrcode");

        if (stopped) return;

        const qrScanner = new Html5Qrcode(
          "employee-qr-reader",
          false
        );

        scanner = qrScanner;

        await qrScanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
          },
          (decodedText) => {
            if (stopped) return;

            stopped = true;

            qrScanner.stop()
              .catch(() => {})
              .finally(() => {
                onCodeRef.current(decodedText);
              });
          },
          () => {
            // Ignore unsuccessful frame scans
          }
        );

      } catch (error) {
        if (stopped) return;

        const message =
          error instanceof Error
            ? error.message
            : "Unable to start the camera.";

        if (message.toLowerCase().includes("permission") ||
            message.toLowerCase().includes("notallowed")) {
          onErrorRef.current(
            "Camera permission denied. Please allow camera access in your browser settings."
          );
        } else {
          onErrorRef.current(message);
        }
      }
    }

    startScanner();

    return () => {
      stopped = true;

      if (scanner?.isScanning) {
        scanner.stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
    };
  }, []);

  return (
    <div
      id="employee-qr-reader"
      className="role-qr-reader"
    />
  );
}

function EmployeePages({ page, onPage, data, token, busy, onDone, onError }: {
  page: string; onPage: (id: string) => void; data: Workspace; token: string; busy: boolean;
  onDone: (message: string) => void; onError: (message: string) => void;
}) {
  const wallet = data.wallet!;
  const active = wallet.allocations.filter((item) => item.status === "active");
  const payable = data.merchants ?? [];
  const categories = [...new Set(payable.map(categoryLabel))];
  const locations = [...new Set(payable.map(locationLabel))];
  const [filterCategory, setFilterCategory] = useState("");
  const [filterLocation, setFilterLocation] = useState("");
  const [filterMerchant, setFilterMerchant] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const filtered = payable.filter((merchant) => {
    if (filterCategory && categoryLabel(merchant) !== filterCategory) return false;
    if (filterLocation && locationLabel(merchant) !== filterLocation) return false;
    if (filterMerchant && merchant.code !== filterMerchant) return false;
    const query = filterSearch.trim().toLowerCase();
    if (!query) return true;
    return [merchant.name, categoryLabel(merchant), locationLabel(merchant), merchant.code]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const byCategory = [...new Set(filtered.map(categoryLabel))].map((category) => ({
    category,
    merchants: filtered.filter((merchant) => categoryLabel(merchant) === category),
  }));
  const [scanning, setScanning] = useState(false);
  const [merchantCode, setMerchantCode] = useState("");
  const [merchantLabel, setMerchantLabel] = useState("");
  useEffect(() => {
    if (page !== "pay") setScanning(false);
  }, [page]);
  const clearFilters = () => {
    setFilterCategory("");
    setFilterLocation("");
    setFilterMerchant("");
    setFilterSearch("");
  };
  const pickMerchant = useCallback((merchant: MerchantRow) => {
    setMerchantCode(merchant.code);
    setMerchantLabel(`${merchant.name} · ${categoryLabel(merchant)} · ${locationLabel(merchant)}`);
  }, []);
  const acceptScan = useCallback(async (raw: string) => {
    try {
      const found = await call<{ code: string; name: string; category?: string }>("/merchants/resolve", token, { method: "POST", body: JSON.stringify({ code: raw }) });
      const match = payable.find((merchant) => merchant.code === found.code);
      setMerchantCode(found.code);
      setMerchantLabel(`${found.name} · ${match ? categoryLabel(match) : found.category ?? "Merchant"}`);
      setScanning(false);
    } catch (reason) {
      onError((reason as Error).message);
      setScanning(false);
    }
  }, [token, onError, payable]);
  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const found = await call<{ code: string; name: string }>("/merchants/resolve", token, { method: "POST", body: JSON.stringify({ code: merchantCode }) });
      const result = await call<{
        code: string; message: string; approved: boolean; pending?: boolean;
        receipt?: { ledger_transaction_id?: number; policy_version?: string }; transaction?: Tx;
      }>("/payments", token, {
        method: "POST",
        body: JSON.stringify({
          token_uid: values.get("token"),
          merchant_code: found.code,
          amount: values.get("amount"),
          description: values.get("description"),
          idempotency_key: crypto.randomUUID(),
        }),
      });
      if (result.approved) {
        onDone(`APPROVED · ${money(result.transaction?.amount ?? String(values.get("amount")))} to ${found.name}. Ledger #${result.receipt?.ledger_transaction_id ?? result.transaction?.id} · ${result.receipt?.policy_version ?? result.code}`);
      } else if (result.pending) {
        onDone(`PENDING_APPROVAL · sent to Finance. ${result.message}`);
      } else {
        onDone(`${result.code}: ${result.message}`);
      }
      setMerchantCode("");
      setMerchantLabel("");
      form.reset();
      onPage("history");
    } catch (reason) { onError((reason as Error).message); }
  }
  function requestReview(row: Tx) {
    const purposeCodes = new Set([
      "CATEGORY_NOT_ALLOWED", "MERCHANT_UNKNOWN", "WRONG_BENEFICIARY",
      "PURPOSE_RESTRICTED", "ORG_SUSPENDED", "ACCOUNT_DISABLED",
      "Merchant is not on the approved list.", "Merchant category is not authorized.",
    ]);
    if (purposeCodes.has(row.reason ?? "")) {
      onError("This payment was blocked for purpose control. Company funds cannot be spent outside the approved merchant categories, and Finance cannot override that.");
      return;
    }
    const justification = window.prompt(`Why should Finance allow this ${money(row.amount)} payment?\nDeclined because: ${row.reason ?? "policy rule"}`, "Business need: please review this payment.");
    if (justification === null) return;
    if (justification.trim().length < 8) { onError("Please give a short justification (at least 8 characters)."); return; }
    call("/exceptions", token, { method: "POST", body: JSON.stringify({ transaction_id: row.id, justification: justification.trim() }) })
      .then(() => onDone("Review request sent to Finance."))
      .catch((reason: Error) => onError(reason.message));
  }

  const filterPanel = categories.length > 0 ? <MerchantFilters
    categories={categories}
    locations={locations}
    merchants={payable}
    category={filterCategory}
    location={filterLocation}
    merchantCode={filterMerchant}
    search={filterSearch}
    onCategory={setFilterCategory}
    onLocation={setFilterLocation}
    onMerchant={setFilterMerchant}
    onSearch={setFilterSearch}
    onClear={clearFilters}
  /> : null;

  if (page === "places") {
    return <>
      <div className="role-head"><div><h1>Places</h1><p className="role-muted">Only merchants your organization admin allowed. Use filters to find a category, location, or merchant.</p></div></div>
      {filterPanel}
      <section className="role-card">
        <div className="role-head" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>Map</h2>
          <span className="role-muted">{filtered.length} of {payable.length} places</span>
        </div>
        {filtered.length === 0
          ? <p className="role-muted">No places match these filters. Clear filters or pick another category.</p>
          : <AllowedMerchantMap merchants={filtered} selected={merchantCode} onSelect={pickMerchant} />}
      </section>
    </>;
  }

  if (page === "pay") {
    return <>
      <div className="role-head"><div><h1>Scan and pay</h1><p className="role-muted">Scan a merchant QR code, enter the amount, and pay. Unauthorized merchants are declined by the payment gateway.</p></div></div>
      <section className="role-card">
        {scanning
          ? <><QrScanner onCode={(value) => { void acceptScan(value); }} onError={onError} /><button type="button" className="role-ghost" onClick={() => setScanning(false)}>Cancel scanning</button></>
          : <button type="button" className="role-primary" onClick={() => { onError(""); setScanning(true); }}>Scan QR code</button>}
        <form className="role-form role-form-wide" onSubmit={pay}>
          <label>Allocation<select name="token" required defaultValue="">{active.map((item) => <option key={item.token_uid} value={item.token_uid}>{item.policy} · {money(item.remaining)}</option>)}</select></label>
          <label>Merchant<input value={merchantLabel} readOnly placeholder="Scan a merchant QR code" required={merchantCode.length === 0} /></label>
          <label>Amount (₹)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
          <label>Description<input name="description" maxLength={140} placeholder="e.g. Flight to client site" /></label>
          <div className="role-actions"><button type="button" className="role-ghost" onClick={() => { setScanning(false); onPage("wallet"); }}>Back to wallet</button><button className="role-primary" disabled={busy || merchantCode.length === 0 || active.length === 0}>Confirm and pay</button></div>
        </form>
      </section>
    </>;
  }

  if (page === "history") {
    return <>
      <div className="role-head"><div><h1>History</h1><p className="role-muted">Settled payments and declined attempts from your wallet.</p></div></div>
      <section className="role-card">
        <p className="role-muted">History is immutable. Gateway decisions are append-only — nothing here can be edited or deleted.</p>
        <h2>Payment history</h2>
        <TxTable rows={data.payments ?? []} onReview={requestReview} />
      </section>
    </>;
  }

  if (page === "allowance") {
    return <>
      <div className="role-head"><div><h1>Travel allowance</h1><p className="role-muted">Where your funds can be spent, and what categories your admin allowed.</p></div></div>
      {wallet.allocations.length === 0 ? <section className="role-card"><p className="role-muted">No funds have been allocated to you yet.</p></section> : <div className="role-cards">{wallet.allocations.map((item) => {
        const allowed = payable.filter((merchant) => item.merchant_ids.includes(merchant.code));
        const labels = [...new Set(allowed.map(categoryLabel))];
        return <article key={item.token_uid} className="role-card" style={{ marginTop: 0 }}><header><strong>{item.policy}</strong><span className={`role-badge ${item.status === "active" ? "ok" : "off"}`}>{item.status}</span></header><p>{money(item.remaining)} <small>of {money(item.initial_amount)}</small></p><ul><li>Expires {when(item.valid_until)}</li><li>Categories: {labels.length ? labels.join(", ") : "None yet"}</li>{allowed.length > 0 && <li>{allowed.map((merchant) => merchant.name).join(" · ")}</li>}</ul>
          <div className="role-actions" style={{ marginTop: 10 }}><button type="button" className="role-ghost" onClick={() => onPage("places")}>View places</button></div>
        </article>;
      })}</div>}
    </>;
  }

  return <>
    <div className="role-head"><div><h1>Welcome, {data.name.split(" ")[0]}</h1><p className="role-muted">Your simulated e₹ wallet.</p></div></div>
    <Stats items={[
      ["Wallet balance", money(wallet.balance)],
      ["Spendable now", money(wallet.spendable)],
      ["Active allocations", String(active.length)],
      ["Payments", String((data.payments ?? []).length)],
    ]} />
    <section className="role-card">
      <div className="role-head" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Recent payments</h2><button type="button" className="role-ghost" onClick={() => onPage("history")}>Full history</button></div>
      <TxTable rows={(data.payments ?? []).slice(0, 3)} onReview={requestReview} />
    </section>
  </>;
}

/* ===================== Finance services (company payments) ===================== */

const FINANCE_SERVICE_LABELS: Record<FinanceServiceKey, string> = {
  software_subscriptions: "Software Subscriptions",
  office_rent: "Office Rent",
  electricity: "Electricity",
  internet_wifi: "Internet / Wi-Fi",
  drinking_water: "Drinking Water",
  housekeeping: "Housekeeping",
  catering: "Catering",
  office_maintenance: "Office Maintenance",
  security_salary: "Security / Salary",
  cloud_azure: "Cloud / Azure",
  corporate_budget: "Corporate Budget",
};

const BILLING_CYCLES: [BillingCycle, string][] = [
  ["monthly", "Monthly"],
  ["quarterly", "Quarterly"],
  ["yearly", "Yearly"],
  ["one_time", "One time"],
];

function getFinanceServiceIcon(key: FinanceServiceKey | ""): string {
  switch (key) {
    case "software_subscriptions": return "💻";
    case "office_rent": return "🏢";
    case "electricity": return "⚡";
    case "internet_wifi": return "🌐";
    case "drinking_water": return "💧";
    case "housekeeping": return "🧹";
    case "catering": return "🍱";
    case "office_maintenance": return "🔧";
    case "security_salary": return "🛡️";
    case "cloud_azure": return "☁️";
    case "corporate_budget": return "💰";
    default: return "₹";
  }
}

function formatBillingCycle(cycle: BillingCycle | null | undefined): string {
  const found = BILLING_CYCLES.find(([value]) => value === cycle);
  return found ? found[1] : "—";
}

function monthlyEquivalent(amount: string | number, cycle: BillingCycle | null | undefined): number {
  const value = Number(amount);
  if (!Number.isFinite(value)) return 0;
  if (cycle === "quarterly") return value / 3;
  if (cycle === "yearly") return value / 12;
  if (cycle === "one_time") return 0;
  return value;
}

function daysUntil(value: string | null | undefined): number | null {
  if (!value) return null;
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(due);
  end.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

function dueLabel(value: string | null | undefined): string {
  const days = daysUntil(value);
  if (days === null) return "No due date";
  if (days < 0) return `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"}`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function monthlyCommitments(services: FinanceService[], subscriptions: SoftwareSubscription[]): number {
  const serviceTotal = services
    .filter((service) => service.enabled && service.key !== "corporate_budget")
    .reduce((sum, service) => sum + monthlyEquivalent(service.amount ?? "0", service.billing_cycle), 0);
  const subscriptionTotal = subscriptions
    .filter((subscription) => subscription.status === "active")
    .reduce(
      (sum, subscription) => sum + monthlyEquivalent(subscription.amount, subscription.billing_cycle),
      0,
    );
  return serviceTotal + subscriptionTotal;
}

function FinanceServicesAdmin({ services, busy, run }: {
  services: FinanceService[];
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const enabledCount = services.filter((service) => service.enabled).length;
  return <>
    <div className="role-head">
      <div>
        <h1>Finance Services</h1>
        <p className="role-muted">
          Enable the company payment services that should appear in the Finance Dashboard.
        </p>
      </div>
      <span className="role-pill">{enabledCount} of {services.length} enabled</span>
    </div>

    <section className="role-card">
      <h2>Organization payment features</h2>
      <p className="role-muted">
        Only enabled services are visible to Finance. Finance configures the amount,
        AutoPay and reminders. Bill fetching from electricity/internet/water providers
        is simulated in this demo and can be replaced by an authorized provider API.
      </p>

      <div className="finance-service-admin-grid">
        {services.map((service) => (
          <article key={service.key} className={`finance-service-admin-card${service.enabled ? " enabled" : ""}`}>
            <div className="finance-service-admin-head">
              <div className="finance-service-admin-title">
                <span className="finance-service-icon">{getFinanceServiceIcon(service.key)}</span>
                <div>
                  <h3>{service.name || FINANCE_SERVICE_LABELS[service.key]}</h3>
                  <p className="role-muted">{service.description}</p>
                </div>
              </div>
              <label className="finance-switch" title={service.enabled ? "Disable service" : "Enable service"}>
                <input
                  type="checkbox"
                  checked={service.enabled}
                  disabled={busy}
                  onChange={() => void run(`/finance/services/${service.key}`, { enabled: !service.enabled }, "PATCH")}
                />
                <span />
              </label>
            </div>

            <div className="finance-service-meta">
              <span className={`role-badge ${service.enabled ? "ok" : "off"}`}>
                {service.enabled ? "Enabled" : "Disabled"}
              </span>
              {service.configured && <span className="role-badge ok">Configured</span>}
              {service.autopay_enabled && <span className="role-badge wait">AutoPay</span>}
              {!service.autopay_enabled && service.reminder_enabled && service.enabled && (
                <span className="role-badge wait">Reminder</span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  </>;
}

function FinancePaymentsTable({ rows }: { rows: FinancePayment[] }) {
  if (rows.length === 0) return <p className="role-muted">No company payments yet.</p>;
  return <div className="role-table-scroll" tabIndex={0} role="region" aria-label="Company payments">
    <table>
      <thead><tr><th>Service</th><th>Amount</th><th>Payment</th><th>Reference</th><th>Status</th><th>Paid</th></tr></thead>
      <tbody>
        {rows.map((payment) => <tr key={payment.id}>
          <td>{payment.service_name}<small className="role-muted">{payment.description}</small></td>
          <td>{money(payment.amount)}</td>
          <td>{payment.autopay ? <span className="role-badge wait">AutoPay</span> : "Manual"}</td>
          <td>{payment.reference ?? "—"}</td>
          <td><span className={`role-badge ${payment.status === "settled" ? "ok" : "off"}`}>{payment.status}</span></td>
          <td>{when(payment.paid_at ?? payment.created_at)}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function FinanceDashboard({ data, busy, run, onPage }: {
  data: Workspace;
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
  onPage: (page: string) => void;
}) {
  const services = (data.finance_services ?? []).filter((service) => service.enabled);
  const payable = services.filter((service) => service.key !== "corporate_budget");
  const subscriptions = data.finance_subscriptions ?? [];
  const payments = data.finance_payments ?? [];
  const reminders = data.finance_reminders ?? [];
  const budget = data.corporate_budget;

  const monthly = monthlyCommitments(services, subscriptions);
  const autopayCount = payable.filter((service) => service.autopay_enabled).length
    + subscriptions.filter((subscription) => subscription.status === "active" && subscription.autopay_enabled).length;
  const reminderCount = reminders.length;
  const budgetMonthly = Number(budget?.monthly_budget ?? "0");
  const budgetSpent = Number(budget?.spent_this_month ?? "0");
  const budgetPercent = budgetMonthly > 0 ? Math.min(100, Math.round((budgetSpent / budgetMonthly) * 100)) : 0;

  const upcoming = [
    ...payable
      .filter((service) => service.next_due_date && daysUntil(service.next_due_date) !== null)
      .map((service) => ({
        id: `service-${service.id}`,
        name: service.name,
        amount: service.amount,
        due: service.next_due_date,
        days: daysUntil(service.next_due_date),
        kind: "service" as const,
        refId: service.id,
      })),
    ...subscriptions
      .filter((subscription) => subscription.status === "active" && subscription.next_due_date)
      .map((subscription) => ({
        id: `subscription-${subscription.id}`,
        name: `${subscription.provider_name}${subscription.plan_name ? ` · ${subscription.plan_name}` : ""}`,
        amount: subscription.amount,
        due: subscription.next_due_date,
        days: daysUntil(subscription.next_due_date),
        kind: "subscription" as const,
        refId: subscription.id,
      })),
  ]
    .filter((item) => item.days !== null && item.days <= 7)
    .sort((left, right) => Number(left.days) - Number(right.days))
    .slice(0, 6);

  return <>
    <div className="role-head">
      <div>
        <h1>Finance Dashboard</h1>
        <p className="role-muted">
          Manage organization payments, subscriptions, recurring expenses and the corporate budget.
        </p>
      </div>
      <button type="button" className="role-ghost" onClick={() => onPage("services")}>Manage payments</button>
    </div>

    <Stats items={[
      ["Company wallet", money(data.treasury_balance ?? "0")],
      ["Monthly commitments", money(monthly)],
      ["AutoPay services", String(autopayCount)],
      ["Pending reminders", String(reminderCount)],
    ]} />

    <section className="role-card">
      <div className="role-head">
        <div>
          <h2>Company Payments</h2>
          <p className="role-muted">Services enabled by your Organization Admin.</p>
        </div>
        <button type="button" className="role-ghost" onClick={() => onPage("subscriptions")}>Subscriptions</button>
      </div>

      {payable.length === 0 ? (
        <div className="finance-empty">
          <h3>No payment services enabled</h3>
          <p className="role-muted">Ask an Organization Admin to enable company payment services.</p>
        </div>
      ) : (
        <div className="finance-service-grid">
          {payable.map((service) => {
            const overdue = (daysUntil(service.next_due_date) ?? 1) < 0;
            return <article key={service.id} className="finance-service-card">
              <div className="finance-service-icon">{getFinanceServiceIcon(service.key)}</div>
              <div className="finance-service-content">
                <div className="finance-service-title">
                  <h3>{service.name}</h3>
                  <div className="finance-service-meta">
                    {service.autopay_enabled && <span className="role-badge ok">AutoPay</span>}
                    {!service.autopay_enabled && service.reminder_enabled && <span className="role-badge wait">Reminder</span>}
                    {service.is_bill_service && <span className="role-badge">Bill</span>}
                  </div>
                </div>
                <p className="role-muted">{service.description}</p>
                <strong className="finance-service-amount">{service.amount ? money(service.amount) : "Amount not configured"}</strong>
                {service.amount && <small className="role-muted">{formatBillingCycle(service.billing_cycle)}</small>}
                {service.next_due_date && <small className={overdue ? "finance-due-date overdue" : "finance-due-date"}>{dueLabel(service.next_due_date)} · {shortDate(service.next_due_date)}</small>}
              </div>
              <div className="finance-service-actions">
                <button
                  type="button"
                  className="role-primary"
                  disabled={busy || !service.amount}
                  onClick={() => void run(`/finance/services/${service.id}/pay`)}
                >
                  Pay now
                </button>
                <button
                  type="button"
                  className="role-ghost"
                  onClick={() => onPage(service.key === "software_subscriptions" ? "subscriptions" : "services")}
                >
                  Manage
                </button>
              </div>
            </article>;
          })}
        </div>
      )}
    </section>

    <section className="role-card">
      <div className="role-head">
        <div>
          <h2>Upcoming payments</h2>
          <p className="role-muted">Payments due in the next 7 days (including overdue items).</p>
        </div>
        <button type="button" className="role-ghost" onClick={() => onPage("reminders")}>View reminders</button>
      </div>
      {upcoming.length === 0 ? <p className="role-muted">Nothing is due in the next 7 days.</p> : (
        <div className="finance-upcoming-list">
          {upcoming.map((item) => <article key={item.id} className="finance-upcoming-row">
            <div>
              <strong>{item.name}</strong>
              <span className="role-muted">{dueLabel(item.due)} · {shortDate(item.due)}</span>
            </div>
            <strong>{item.amount ? money(item.amount) : "—"}</strong>
            <button
              type="button"
              className="role-primary"
              disabled={busy}
              onClick={() => void run(item.kind === "service"
                ? `/finance/services/${item.refId}/pay`
                : `/finance/subscriptions/${item.refId}/pay`)}
            >
              Pay
            </button>
          </article>)}
        </div>
      )}
    </section>

    <section className="role-card">
      <div className="role-head">
        <h2>Corporate Budget</h2>
        <button type="button" className="role-ghost" onClick={() => onPage("budget")}>Manage budget</button>
      </div>
      {!budget || (Number(budget.annual_budget) === 0 && Number(budget.monthly_budget) === 0) ? (
        <p className="role-muted">Corporate budget has not been configured. Set an annual and monthly envelope to cap company payments.</p>
      ) : (
        <>
          <Stats items={[
            ["Annual budget", money(budget.annual_budget)],
            ["Monthly budget", money(budget.monthly_budget)],
            ["Spent this month", money(budget.spent_this_month)],
            ["Remaining this month", money(budget.remaining_monthly)],
          ]} />
          <div className="finance-budget-track" aria-label={`${budgetPercent}% of the monthly budget used`}>
            <span className={budgetPercent >= 90 ? "finance-budget-fill danger" : "finance-budget-fill"} style={{ width: `${budgetPercent}%` }} />
          </div>
          <p className="role-muted">{budgetPercent}% of the monthly budget used · {money(budget.remaining_monthly)} remaining.</p>
        </>
      )}
    </section>

    <section className="role-card">
      <div className="role-head">
        <h2>Recent company payments</h2>
        <button type="button" className="role-ghost" onClick={() => onPage("history")}>Full history</button>
      </div>
      <FinancePaymentsTable rows={payments.slice(0, 6)} />
    </section>
  </>;
}

type ServiceForm = {
  amount: string;
  billing_cycle: BillingCycle;
  provider_name: string;
  account_reference: string;
  next_due_date: string;
  autopay_enabled: boolean;
  reminder_enabled: boolean;
};

const blankServiceForm = (): ServiceForm => ({
  amount: "",
  billing_cycle: "monthly",
  provider_name: "",
  account_reference: "",
  next_due_date: "",
  autopay_enabled: false,
  reminder_enabled: true,
});

const serviceFormFrom = (service: FinanceService): ServiceForm => ({
  amount: service.amount ?? "",
  billing_cycle: service.billing_cycle ?? "monthly",
  provider_name: service.provider_name ?? "",
  account_reference: service.account_reference ?? "",
  next_due_date: toLocalInput(service.next_due_date),
  autopay_enabled: service.autopay_enabled,
  reminder_enabled: service.reminder_enabled,
});

function FinanceServicesPage({ services, busy, run }: {
  services: FinanceService[];
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<FinanceService | null>(null);
  const [form, setForm] = useState<ServiceForm>(blankServiceForm);
  const [saving, setSaving] = useState(false);
  const enabled = services.filter((service) => service.enabled && service.key !== "corporate_budget");

  const openService = (service: FinanceService) => {
    setSelected(service);
    setForm(serviceFormFrom(service));
  };

  const settingsBody = () => ({
    amount: form.amount.trim() ? form.amount.trim() : null,
    billing_cycle: form.billing_cycle,
    provider_name: form.provider_name.trim() || null,
    account_reference: form.account_reference.trim() || null,
    next_due_date: form.next_due_date ? new Date(form.next_due_date).toISOString() : null,
    autopay_enabled: form.autopay_enabled,
    reminder_enabled: form.autopay_enabled ? false : form.reminder_enabled,
  });

  async function saveSettings() {
    if (!selected) return;
    setSaving(true);
    const ok = await run(`/finance/services/${selected.id}`, settingsBody(), "PATCH");
    setSaving(false);
    if (ok) setSelected(null);
  }

  async function fetchBill() {
    if (!selected) return;
    setSaving(true);
    const saved = await run(`/finance/services/${selected.id}`, settingsBody(), "PATCH");
    if (saved) {
      await run(`/finance/services/${selected.id}/bill`, {
        provider_name: form.provider_name.trim() || null,
        account_reference: form.account_reference.trim() || null,
      });
    }
    setSaving(false);
    setSelected(null);
  }

  return <>
    <div className="role-head">
      <div>
        <h1>Company Payments</h1>
        <p className="role-muted">Configure amounts, recurring preferences and bill fetching for enabled services.</p>
      </div>
      <button type="button" className="role-ghost" onClick={() => setSelected(null)}>Close</button>
    </div>

    {enabled.length === 0 ? (
      <section className="role-card"><p className="role-muted">No payment services are enabled. Ask an Organization Admin to enable them.</p></section>
    ) : (
      <div className="finance-service-grid">
        {enabled.map((service) => <article key={service.id} className="finance-service-card">
          <div className="finance-service-icon">{getFinanceServiceIcon(service.key)}</div>
          <div className="finance-service-content">
            <div className="finance-service-title">
              <h3>{service.name}</h3>
              <div className="finance-service-meta">
                {service.autopay_enabled && <span className="role-badge ok">AutoPay</span>}
                {!service.autopay_enabled && service.reminder_enabled && <span className="role-badge wait">Reminder</span>}
              </div>
            </div>
            <p className="role-muted">{service.description}</p>
            <strong className="finance-service-amount">{service.amount ? money(service.amount) : "Not configured"}</strong>
            {service.amount && <small className="role-muted">{formatBillingCycle(service.billing_cycle)}{service.provider_name ? ` · ${service.provider_name}` : ""}</small>}
            {service.account_reference && <small className="role-muted">Account: {service.account_reference}</small>}
            {service.next_due_date && <small className="finance-due-date">{dueLabel(service.next_due_date)} · {shortDate(service.next_due_date)}</small>}
          </div>
          <div className="finance-service-actions">
            <button type="button" className="role-primary" disabled={busy || !service.amount} onClick={() => void run(`/finance/services/${service.id}/pay`)}>Pay now</button>
            <button type="button" className="role-ghost" onClick={() => openService(service)}>Configure</button>
          </div>
        </article>)}
      </div>
    )}

    {selected && (
      <div className="finance-modal-backdrop" role="presentation">
        <section className="finance-modal" role="dialog" aria-modal="true" aria-label={`${selected.name} settings`}>
          <div className="role-head">
            <div>
              <h2>{selected.name}</h2>
              <p className="role-muted">Service configuration and payment preferences</p>
            </div>
            <button type="button" className="role-ghost" onClick={() => setSelected(null)} aria-label="Close">✕</button>
          </div>

          <div className="role-form">
            <div className="finance-form-grid">
              <label>Amount (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} /></label>
              <label>Billing cycle<select value={form.billing_cycle} onChange={(event) => setForm((current) => ({ ...current, billing_cycle: event.target.value as BillingCycle }))}>
                {BILLING_CYCLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>Provider / vendor<input value={form.provider_name} placeholder="BESCOM, landlord, supplier…" onChange={(event) => setForm((current) => ({ ...current, provider_name: event.target.value }))} /></label>
              <label>Consumer / account number<input value={form.account_reference} onChange={(event) => setForm((current) => ({ ...current, account_reference: event.target.value }))} /></label>
              <label>Next due date<input type="datetime-local" value={form.next_due_date} onChange={(event) => setForm((current) => ({ ...current, next_due_date: event.target.value }))} /></label>
            </div>

            <div className="finance-settings-row">
              <div>
                <strong>AutoPay</strong>
                <p className="role-muted">Automatically pay this service on its scheduled due date.</p>
              </div>
              <PolicySwitch
                checked={form.autopay_enabled}
                label="AutoPay"
                onChange={(value) => setForm((current) => ({ ...current, autopay_enabled: value, reminder_enabled: value ? false : true }))}
              />
            </div>

            <div className="finance-settings-row">
              <div>
                <strong>Payment reminder</strong>
                <p className="role-muted">Show this service in Reminders before it is due.</p>
              </div>
              <PolicySwitch
                checked={form.reminder_enabled && !form.autopay_enabled}
                label="Payment reminder"
                onChange={(value) => setForm((current) => ({ ...current, reminder_enabled: value, autopay_enabled: value ? false : current.autopay_enabled }))}
              />
            </div>

            {selected.is_bill_service && (
              <p className="role-muted">
                Bill fetching is simulated for this demo. On the first fetch, the account details above are saved;
                later fetches refresh the amount and due date automatically.
              </p>
            )}

            <div className="role-actions">
              <button type="button" className="role-primary" disabled={busy || saving} onClick={() => void saveSettings()}>Save settings</button>
              {selected.is_bill_service && <button type="button" className="role-primary" disabled={busy || saving} onClick={() => void fetchBill()}>Fetch current bill</button>}
              <button type="button" className="role-ghost" disabled={busy || saving || !selected.amount} onClick={() => void run(`/finance/services/${selected.id}/pay`)}>Pay now</button>
              <button type="button" className="role-ghost" disabled={saving} onClick={() => setSelected(null)}>Cancel</button>
            </div>
          </div>
        </section>
      </div>
    )}
  </>;
}

type SubscriptionForm = {
  provider_name: string;
  plan_name: string;
  seats: string;
  amount: string;
  billing_cycle: BillingCycle;
  next_due_date: string;
  account_reference: string;
  autopay_enabled: boolean;
  reminder_enabled: boolean;
};

const blankSubscriptionForm = (): SubscriptionForm => ({
  provider_name: "",
  plan_name: "",
  seats: "1",
  amount: "",
  billing_cycle: "monthly",
  next_due_date: "",
  account_reference: "",
  autopay_enabled: false,
  reminder_enabled: true,
});

const subscriptionFormFrom = (subscription: SoftwareSubscription): SubscriptionForm => ({
  provider_name: subscription.provider_name,
  plan_name: subscription.plan_name,
  seats: String(subscription.seats),
  amount: subscription.amount,
  billing_cycle: subscription.billing_cycle,
  next_due_date: toLocalInput(subscription.next_due_date),
  account_reference: subscription.account_reference ?? "",
  autopay_enabled: subscription.autopay_enabled,
  reminder_enabled: subscription.reminder_enabled,
});

function SoftwareSubscriptionsPage({ data, busy, run }: {
  data: Workspace;
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const service = (data.finance_services ?? []).find((item) => item.key === "software_subscriptions");
  const subscriptions = data.finance_subscriptions ?? [];
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<SubscriptionForm>(blankSubscriptionForm);
  const editing = editingId !== null;

  function closeForm() {
    setAdding(false);
    setEditingId(null);
    setForm(blankSubscriptionForm());
  }

  function openAdd() {
    if (adding && editingId === null) {
      closeForm();
      return;
    }
    setEditingId(null);
    setForm(blankSubscriptionForm());
    setAdding(true);
  }

  function openEdit(subscription: SoftwareSubscription) {
    setEditingId(subscription.id);
    setForm(subscriptionFormFrom(subscription));
    setAdding(true);
  }

  async function saveSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = {
      provider_name: form.provider_name.trim(),
      plan_name: form.plan_name.trim() || null,
      seats: Number(form.seats),
      amount: form.amount,
      billing_cycle: form.billing_cycle,
      next_due_date: form.next_due_date ? new Date(form.next_due_date).toISOString() : null,
      account_reference: form.account_reference.trim() || null,
      autopay_enabled: form.autopay_enabled,
      reminder_enabled: form.autopay_enabled ? false : form.reminder_enabled,
    };
    const ok = editingId !== null
      ? await run(`/finance/subscriptions/${editingId}`, body, "PATCH")
      : await run("/finance/subscriptions", body);
    if (ok) closeForm();
  }

  if (!service?.enabled) {
    return <>
      <div className="role-head"><div><h1>Software Subscriptions</h1><p className="role-muted">Cursor, Claude and other company software.</p></div></div>
      <section className="role-card"><p className="role-muted">Software Subscriptions is not enabled. Ask an Organization Admin to enable it in Finance Services.</p></section>
    </>;
  }

  const totalMonthly = subscriptions.reduce((sum, item) => sum + monthlyEquivalent(item.amount, item.billing_cycle), 0);

  return <>
    <div className="role-head">
      <div>
        <h1>Software Subscriptions</h1>
        <p className="role-muted">Recharge company software like Cursor, Claude or Azure. Each subscription is paid from the company wallet.</p>
      </div>
      <button type="button" className={adding ? "role-ghost" : "role-primary"} disabled={busy} onClick={adding ? closeForm : openAdd}>
        {adding ? "Close" : "+ Add subscription"}
      </button>
    </div>

    <Stats items={[
      ["Active subscriptions", String(subscriptions.filter((item) => item.status === "active").length)],
      ["Monthly software spend", money(totalMonthly)],
      ["AutoPay", String(subscriptions.filter((item) => item.status === "active" && item.autopay_enabled).length)],
      ["Users covered", String(subscriptions.reduce((sum, item) => sum + item.seats, 0))],
    ]} />

    {adding && <section className="role-card role-card-add">
      <h2>{editing ? "Edit software subscription" : "Add software subscription"}</h2>
      <form className="role-form role-form-wide" onSubmit={saveSubscription}>
        <label>Provider<input required value={form.provider_name} placeholder="Cursor, Claude, Microsoft Azure…" onChange={(event) => setForm((current) => ({ ...current, provider_name: event.target.value }))} /></label>
        <label>Plan<input value={form.plan_name} placeholder="Business / Pro / Team" onChange={(event) => setForm((current) => ({ ...current, plan_name: event.target.value }))} /></label>
        <label>Users / seats<input required type="number" min="1" step="1" value={form.seats} onChange={(event) => setForm((current) => ({ ...current, seats: event.target.value }))} /></label>
        <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} /></label>
        <label>Billing cycle<select value={form.billing_cycle} onChange={(event) => setForm((current) => ({ ...current, billing_cycle: event.target.value as BillingCycle }))}>
          {BILLING_CYCLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Next payment<input type="datetime-local" value={form.next_due_date} onChange={(event) => setForm((current) => ({ ...current, next_due_date: event.target.value }))} /></label>
        <label>Account reference<input value={form.account_reference} placeholder="company-cursor-account" onChange={(event) => setForm((current) => ({ ...current, account_reference: event.target.value }))} /></label>
        <div className="finance-settings-row">
          <div><strong>AutoPay</strong><p className="role-muted">Pay automatically on the next payment date.</p></div>
          <PolicySwitch checked={form.autopay_enabled} label="AutoPay" onChange={(value) => setForm((current) => ({ ...current, autopay_enabled: value, reminder_enabled: value ? false : true }))} />
        </div>
        <div className="finance-settings-row">
          <div><strong>Reminder</strong><p className="role-muted">Remind Finance when AutoPay is off.</p></div>
          <PolicySwitch checked={form.reminder_enabled && !form.autopay_enabled} label="Reminder" onChange={(value) => setForm((current) => ({ ...current, reminder_enabled: value, autopay_enabled: value ? false : current.autopay_enabled }))} />
        </div>
        <div className="role-actions">
          <button className="role-primary" disabled={busy}>{editing ? "Save changes" : "Add subscription"}</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={closeForm}>Cancel</button>
        </div>
      </form>
    </section>}

    {subscriptions.length === 0 ? (
      <section className="role-card"><p className="role-muted">No software subscriptions yet. Add Cursor, Claude or another provider to start recharging.</p></section>
    ) : (
      <div className="finance-service-grid">
        {subscriptions.map((subscription) => <article key={subscription.id} className="finance-service-card">
          <div className="finance-service-icon">💻</div>
          <div className="finance-service-content">
            <div className="finance-service-title">
              <h3>{subscription.provider_name}{subscription.plan_name ? ` · ${subscription.plan_name}` : ""}</h3>
              <div className="finance-service-meta">
                <span className={`role-badge ${subscription.status === "active" ? "ok" : "off"}`}>{subscription.status}</span>
                {subscription.autopay_enabled && <span className="role-badge ok">AutoPay</span>}
                {!subscription.autopay_enabled && subscription.reminder_enabled && <span className="role-badge wait">Reminder</span>}
              </div>
            </div>
            <p className="role-muted">{subscription.seats} user{subscription.seats === 1 ? "" : "s"}{subscription.account_reference ? ` · ${subscription.account_reference}` : ""}</p>
            <strong className="finance-service-amount">{money(subscription.amount)}</strong>
            <small className="role-muted">{formatBillingCycle(subscription.billing_cycle)}</small>
            {subscription.next_due_date && <small className="finance-due-date">{dueLabel(subscription.next_due_date)} · {shortDate(subscription.next_due_date)}</small>}
          </div>
          <div className="finance-service-actions">
            <button type="button" className="role-primary" disabled={busy} onClick={() => void run(`/finance/subscriptions/${subscription.id}/pay`)}>Pay now</button>
            <button type="button" className="role-ghost" disabled={busy} onClick={() => openEdit(subscription)}>Edit</button>
            <button
              type="button"
              className="role-ghost"
              disabled={busy}
              onClick={() => void run(`/finance/subscriptions/${subscription.id}`, { autopay_enabled: !subscription.autopay_enabled }, "PATCH")}
            >
              {subscription.autopay_enabled ? "Turn off AutoPay" : "Enable AutoPay"}
            </button>
            <button
              type="button"
              className="role-ghost"
              disabled={busy}
              onClick={() => void run(`/finance/subscriptions/${subscription.id}`, { status: subscription.status === "active" ? "paused" : "active" }, "PATCH")}
            >
              {subscription.status === "active" ? "Pause" : "Resume"}
            </button>
          </div>
        </article>)}
      </div>
    )}
  </>;
}

function AutoPayPage({ data, busy, run }: {
  data: Workspace;
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const services = (data.finance_services ?? []).filter(
    (service) => service.enabled && service.autopay_enabled && service.key !== "corporate_budget",
  );
  const subscriptions = (data.finance_subscriptions ?? []).filter(
    (subscription) => subscription.status === "active" && subscription.autopay_enabled,
  );
  const total = services.reduce((sum, service) => sum + monthlyEquivalent(service.amount ?? "0", service.billing_cycle), 0)
    + subscriptions.reduce((sum, subscription) => sum + monthlyEquivalent(subscription.amount, subscription.billing_cycle), 0);

  return <>
    <div className="role-head">
      <div>
        <h1>AutoPay</h1>
        <p className="role-muted">
          AutoPay settles enabled services automatically when they are due. The scheduler also runs when the
          Finance workspace loads, and can be triggered manually here.
        </p>
      </div>
      <button type="button" className="role-primary" disabled={busy} onClick={() => void run("/finance/autopay/run")}>Run AutoPay now</button>
    </div>

    <Stats items={[
      ["AutoPay services", String(services.length + subscriptions.length)],
      ["Monthly AutoPay", money(total)],
      ["Company wallet", money(data.treasury_balance ?? "0")],
      ["Reminders", String((data.finance_reminders ?? []).length)],
    ]} />

    <section className="role-card">
      <h2>Active AutoPay</h2>
      {(services.length + subscriptions.length) === 0 ? (
        <p className="role-muted">No AutoPay is enabled. Enable it while configuring a service or subscription.</p>
      ) : (
        <div className="finance-upcoming-list">
          {services.map((service) => <article key={`service-${service.id}`} className="finance-upcoming-row">
            <div>
              <strong>{getFinanceServiceIcon(service.key)} {service.name}</strong>
              <span className="role-muted">{service.next_due_date ? `${dueLabel(service.next_due_date)} · ${shortDate(service.next_due_date)}` : "No due date"}</span>
            </div>
            <strong>{service.amount ? money(service.amount) : "—"}</strong>
            <button type="button" className="role-ghost" disabled={busy} onClick={() => void run(`/finance/services/${service.id}`, { autopay_enabled: false }, "PATCH")}>Turn off</button>
          </article>)}
          {subscriptions.map((subscription) => <article key={`subscription-${subscription.id}`} className="finance-upcoming-row">
            <div>
              <strong>💻 {subscription.provider_name}</strong>
              <span className="role-muted">{subscription.next_due_date ? `${dueLabel(subscription.next_due_date)} · ${shortDate(subscription.next_due_date)}` : "No due date"}</span>
            </div>
            <strong>{money(subscription.amount)}</strong>
            <button type="button" className="role-ghost" disabled={busy} onClick={() => void run(`/finance/subscriptions/${subscription.id}`, { autopay_enabled: false }, "PATCH")}>Turn off</button>
          </article>)}
        </div>
      )}
    </section>
  </>;
}

function RemindersPage({ data, busy, run }: {
  data: Workspace;
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const reminders = data.finance_reminders ?? [];
  const overdue = reminders.filter((item) => item.days_until < 0).length;
  return <>
    <div className="role-head">
      <div>
        <h1>Reminders</h1>
        <p className="role-muted">Services with reminders enabled. AutoPay services are excluded because they settle automatically.</p>
      </div>
      <span className="role-pill">{reminders.length} pending</span>
    </div>

    <Stats items={[
      ["Pending reminders", String(reminders.length)],
      ["Overdue", String(overdue)],
      ["Due this week", String(reminders.filter((item) => item.days_until >= 0 && item.days_until <= 7).length)],
      ["Company wallet", money(data.treasury_balance ?? "0")],
    ]} />

    <section className="role-card">
      <h2>Upcoming payments</h2>
      {reminders.length === 0 ? <p className="role-muted">No reminders. Configure a due date and enable reminders for a service.</p> : (
        <div className="finance-upcoming-list">
          {reminders.map((item) => <article key={item.id} className="finance-upcoming-row">
            <div>
              <strong>{item.kind === "service" ? "🏢" : "💻"} {item.name}</strong>
              <span className={`role-muted${item.days_until < 0 ? " finance-overdue-text" : ""}`}>
                {dueLabel(item.due_date)} · {shortDate(item.due_date)}{item.provider_name ? ` · ${item.provider_name}` : ""}
              </span>
            </div>
            <strong>{item.amount ? money(item.amount) : "—"}</strong>
            <div className="role-actions">
              <button
                type="button"
                className="role-primary"
                disabled={busy}
                onClick={() => void run(item.kind === "service"
                  ? `/finance/services/${item.service_id}/pay`
                  : `/finance/subscriptions/${item.subscription_id}/pay`)}
              >
                Pay now
              </button>
              <button
                type="button"
                className="role-ghost"
                disabled={busy}
                onClick={() => void run(item.kind === "service"
                  ? `/finance/services/${item.service_id}`
                  : `/finance/subscriptions/${item.subscription_id}`,
                  { autopay_enabled: true }, "PATCH")}
              >
                Enable AutoPay
              </button>
            </div>
          </article>)}
        </div>
      )}
    </section>
  </>;
}

function CorporateBudgetPage({ data, busy, run }: {
  data: Workspace;
  busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const budget = data.corporate_budget;
  const [annual, setAnnual] = useState(budget?.annual_budget ?? "");
  const [monthly, setMonthly] = useState(budget?.monthly_budget ?? "");
  const services = (data.finance_services ?? []).filter((service) => service.enabled && service.key !== "corporate_budget");
  const subscriptions = (data.finance_subscriptions ?? []).filter((subscription) => subscription.status === "active");
  const monthlyBudget = Number(budget?.monthly_budget ?? "0");
  const spent = Number(budget?.spent_this_month ?? "0");
  const percent = monthlyBudget > 0 ? Math.min(100, Math.round((spent / monthlyBudget) * 100)) : 0;

  async function saveBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run("/finance/budget", { annual_budget: annual, monthly_budget: monthly }, "PATCH");
  }

  return <>
    <div className="role-head">
      <div>
        <h1>Corporate Budget</h1>
        <p className="role-muted">Set the annual and monthly envelope for company payments. The server blocks payments that would exceed the monthly budget.</p>
      </div>
    </div>

    <Stats items={[
      ["Annual budget", money(budget?.annual_budget ?? "0")],
      ["Monthly budget", money(budget?.monthly_budget ?? "0")],
      ["Spent this month", money(budget?.spent_this_month ?? "0")],
      ["Remaining this month", money(budget?.remaining_monthly ?? "0")],
    ]} />

    <section className="role-card">
      <h2>Budget usage this month</h2>
      <div className="finance-budget-track" aria-label={`${percent}% of the monthly budget used`}>
        <span className={percent >= 90 ? "finance-budget-fill danger" : "finance-budget-fill"} style={{ width: `${percent}%` }} />
      </div>
      <p className="role-muted">{percent}% used · {money(budget?.remaining_monthly ?? "0")} remaining · {money(budget?.remaining_yearly ?? "0")} left this year.</p>

      <form className="role-form role-form-wide" onSubmit={saveBudget}>
        <label>Annual budget (₹)<input required type="number" min="0" step="0.01" value={annual} onChange={(event) => setAnnual(event.target.value)} /></label>
        <label>Monthly budget (₹)<input required type="number" min="0" step="0.01" value={monthly} onChange={(event) => setMonthly(event.target.value)} /></label>
        <div className="role-actions">
          <button className="role-primary" disabled={busy}>Save budget</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={() => { setAnnual(budget?.annual_budget ?? ""); setMonthly(budget?.monthly_budget ?? ""); }}>Reset</button>
        </div>
      </form>
    </section>

    <section className="role-card">
      <h2>Recurring commitments</h2>
      <p className="role-muted">Estimated monthly spend from enabled services and software subscriptions.</p>
      {services.length + subscriptions.length === 0 ? <p className="role-muted">No enabled services yet.</p> : (
        <table>
          <thead><tr><th>Service</th><th>Amount</th><th>Cycle</th><th>Monthly equivalent</th></tr></thead>
          <tbody>
            {services.map((service) => <tr key={`service-${service.id}`}>
              <td>{getFinanceServiceIcon(service.key)} {service.name}</td>
              <td>{service.amount ? money(service.amount) : "—"}</td>
              <td>{formatBillingCycle(service.billing_cycle)}</td>
              <td>{service.amount ? money(monthlyEquivalent(service.amount, service.billing_cycle)) : "—"}</td>
            </tr>)}
            {subscriptions.map((subscription) => <tr key={`subscription-${subscription.id}`}>
              <td>💻 {subscription.provider_name}{subscription.plan_name ? ` · ${subscription.plan_name}` : ""}</td>
              <td>{money(subscription.amount)}</td>
              <td>{formatBillingCycle(subscription.billing_cycle)}</td>
              <td>{money(monthlyEquivalent(subscription.amount, subscription.billing_cycle))}</td>
            </tr>)}
          </tbody>
        </table>
      )}
    </section>
  </>;
}

function FinanceHome({ page, data, busy, run, token, onDone, onError, onPage }: {
  page: string; data: Workspace; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean>;
  token: string; onDone: (message: string) => void; onError: (message: string) => void;
  onPage: (page: string) => void;
}) {
  const [policyDecliningId, setPolicyDecliningId] = useState<number | null>(null);
  const [policyDeclineReasons, setPolicyDeclineReasons] = useState<Record<number, string>>({});
  const [decliningId, setDecliningId] = useState<number | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<number, string>>({});
  const people = data.users ?? [];
  const policies = (data.policies ?? []).filter((policy) => policy.status === "active");
  const pendingMerchants = (data.merchants ?? []).filter((merchant) => !merchant.payable && merchant.company_approval !== "DECLINED");
  async function allocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const ok = await run("/tokens/allocate", {
      owner_id: Number(values.get("owner")),
      policy_id: Number(values.get("policy")),
      amount: values.get("amount"),
      valid_until: new Date(`${values.get("expiry")}T23:59:59`).toISOString(),
    });
    if (ok) form.reset();
  }
  const financeServices = data.finance_services ?? [];
  if (page === "home") return <FinanceDashboard data={data} busy={busy} run={run} onPage={onPage} />;
  if (page === "services") return <FinanceServicesPage services={financeServices} busy={busy} run={run} />;
  if (page === "subscriptions") return <SoftwareSubscriptionsPage data={data} busy={busy} run={run} />;
  if (page === "autopay") return <AutoPayPage data={data} busy={busy} run={run} />;
  if (page === "reminders") return <RemindersPage data={data} busy={busy} run={run} />;
  if (page === "budget") return <CorporateBudgetPage data={data} busy={busy} run={run} />;
  if (page === "history") return <>
    <h1>History</h1>
    <p className="role-muted">Merchant approval decisions and company payments recorded in the ledger.</p>
    <section className="role-card"><h2>Merchant decisions</h2>
      {(data.merchant_history ?? []).length === 0
        ? <p className="role-muted">No merchant approval decisions have been recorded yet.</p>
        : <div className="role-table-scroll" role="region" aria-label="Merchant approval history" tabIndex={0}>
          <table><thead><tr><th>Merchant</th><th>Code</th><th>Decision</th><th>Reviewed by</th><th>Date</th></tr></thead><tbody>
            {(data.merchant_history ?? []).map((item) => <tr key={item.id}><td>{item.merchant_name}</td><td>{item.merchant_code}</td><td><span className={`role-badge ${item.decision === "Approved" ? "ok" : "off"}`}>{item.decision}</span></td><td>{item.actor}</td><td>{when(item.created_at)}</td></tr>)}
          </tbody></table>
        </div>}
    </section>
    <section className="role-card"><h2>Company payments</h2>
      <p className="role-muted">Rent, utilities, salaries and software subscriptions settled from the company ledger.</p>
      <FinancePaymentsTable rows={data.finance_payments ?? []} />
    </section>
  </>;
  if (page === "approvals") return <>
    <h1>Approvals</h1>
    {/* <section className="role-card"><h2>Policies waiting</h2>
      {(data.policies ?? []).filter((policy) => policy.status === "pending").length === 0 ? <p className="role-muted">No policies are waiting.</p> : (data.policies ?? []).filter((policy) => policy.status === "pending").map((policy) => <article key={policy.id} className="role-row"><div><strong>{policy.name}</strong><span>{policy.beneficiary} · {money(policy.budget)}</span></div><button type="button" className="role-primary" disabled={busy} onClick={() => run(`/policies/${policy.id}/approval`)}>Approve</button></article>)}
    </section> */}
    <section className="role-card">
  <h2>Policies waiting</h2>

  <p className="role-muted">
    Review budget policies submitted by the Organization Admin.
    Rejection requires a comment explaining the reason.
  </p>

  {(data.policies ?? []).filter((policy) => policy.status === "pending").length === 0 ? (
    <p className="role-muted">No policies are waiting.</p>
  ) : (
    (data.policies ?? [])
      .filter((policy) => policy.status === "pending")
      .map((policy) => {
        const isDeclining = policyDecliningId === policy.id;
        const reason = policyDeclineReasons[policy.id] ?? "";

        return (
          <article key={policy.id} className="role-row">
            <div>
              <strong>{policy.name}</strong>
              <span>
                {policy.beneficiary} · {money(policy.budget)}
              </span>

              {policy.valid_until && (
                <span>Valid until: {when(policy.valid_until)}</span>
              )}
            </div>

            {!isDeclining ? (
              <div className="role-actions">
                <button
                  type="button"
                  className="role-primary"
                  disabled={busy}
                  onClick={() =>
                    run(`/policies/${policy.id}/approval`, {
                      approved: true,
                    })
                  }
                >
                  Approve
                </button>

                <button
                  type="button"
                  className="role-danger"
                  disabled={busy}
                  onClick={() => setPolicyDecliningId(policy.id)}
                >
                  Decline
                </button>
              </div>
            ) : (
              <div className="role-decline-form">
                <label>
                  Review comment (required to decline)

                  <textarea
                    rows={3}
                    maxLength={500}
                    value={reason}
                    placeholder="Explain why this policy is being declined..."
                    disabled={busy}
                    onChange={(event) =>
                      setPolicyDeclineReasons((current) => ({
                        ...current,
                        [policy.id]: event.target.value,
                      }))
                    }
                  />
                </label>

                <small className="role-muted">
                  Minimum 5 characters · Maximum 500 characters
                  {" "}
                  {reason.trim().length}/500
                </small>

                <div className="role-actions">
                  <button
                    type="button"
                    className="role-danger"
                    disabled={
                      busy ||
                      reason.trim().length < 5 ||
                      reason.trim().length > 500
                    }
                    onClick={async () => {
                      const reviewReason = reason.trim();

                      if (
                        reviewReason.length < 5 ||
                        reviewReason.length > 500
                      ) {
                        onError(
                          "Please enter a rejection reason between 5 and 500 characters."
                        );
                        return;
                      }

                      const ok = await run(
                        `/policies/${policy.id}/approval`,
                        {
                          approved: false,
                          reason: reviewReason,
                        }
                      );

                      if (ok) {
                        setPolicyDecliningId(null);
                        setPolicyDeclineReasons((current) => {
                          const updated = { ...current };
                          delete updated[policy.id];
                          return updated;
                        });
                      }
                    }}
                  >
                    Confirm Decline
                  </button>

                  <button
                    type="button"
                    className="role-ghost"
                    disabled={busy}
                    onClick={() => {
                      setPolicyDecliningId(null);
                      setPolicyDeclineReasons((current) => {
                        const updated = { ...current };
                        delete updated[policy.id];
                        return updated;
                      });
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })
  )}
</section>


    
    <section className="role-card"><h2>Merchant approval requests</h2>
      <p className="role-muted">New merchants submitted by organization admins appear here. Only Finance can approve or decline them.</p>
      {pendingMerchants.length === 0 ? <p className="role-muted">No merchants are waiting for approval.</p> : pendingMerchants.map((merchant) => <article key={merchant.id} className="role-row"><div><strong>{merchant.name}</strong><span>{merchant.code} · {merchant.status}</span></div>
        <div className="role-actions">
          {merchant.company_approval === "SUSPENDED"
            ? <button type="button" className="role-primary" disabled={busy} onClick={() => run(`/merchants/${merchant.id}/status`, { action: "activate" }, "PATCH")}>Reactivate</button>
            : <>
              <button type="button" className="role-primary" disabled={busy} onClick={() => run(`/merchants/${merchant.id}/status`, { action: "approve" }, "PATCH")}>Approve</button>
              {merchant.company_approval !== "DECLINED" && <button type="button" className="role-danger" disabled={busy} onClick={() => {
                if (window.confirm(`Decline ${merchant.name} for payment approval?`)) {
                  void run(`/merchants/${merchant.id}/status`, { action: "decline" }, "PATCH");
                }
              }}>Decline</button>}
            </>}
        </div>
      </article>)}
    </section>
    {/* <section className="role-card"><h2>Exception requests</h2>
      {(data.exceptions ?? []).length === 0 ? <p className="role-muted">No exception requests.</p> : (data.exceptions ?? []).map((item) => <article key={item.id} className="role-row"><div><strong>{money(item.amount)} · {item.status}</strong><span>{item.reason} · {item.justification}</span></div>
        {item.status === "pending" && <div className="role-actions">
          <button type="button" className="role-primary" disabled={busy} onClick={() => run(`/exceptions/${item.id}/decision`, { approved: true, reason: "Reviewed by Finance; current controls were revalidated." })}>Approve and settle</button>
          <button type="button" className="role-ghost" disabled={busy} onClick={() => {
            const reason = window.prompt("Reason for declining:", "Declined after Finance review.");
            if (reason === null || reason.trim().length < 3) return;
            void run(`/exceptions/${item.id}/decision`, { approved: false, reason: reason.trim() });
          }}>Decline</button>
        </div>}
      </article>)}
    </section> */}
  <section className="role-card">
  <h2>Exception requests</h2>
  <p className="role-muted">
    Review employee requests. A reason is required when declining a request.
  </p>

  {(data.exceptions ?? []).length === 0 ? (
    <p className="role-muted">No exception requests.</p>
  ) : (
    (data.exceptions ?? []).map((item) => {
      const declineReason = declineReasons[item.id] ?? "";
      const isDeclining = decliningId === item.id;

      return (
        <article key={item.id} className="role-row">
          <div>
            <strong>
              {money(item.amount)} · {item.status.toUpperCase()}
            </strong>

            <span>
              Payment reason: {item.reason ?? "Not specified"}
            </span>

            <span>
              Employee justification: {item.justification}
            </span>

            {item.decision_reason && (
              <span className="role-muted">
                Finance review comment: {item.decision_reason}
              </span>
            )}
          </div>

          {item.status === "pending" && (
            <div className="role-actions">
              <button
                type="button"
                className="role-primary"
                disabled={busy || isDeclining}
                onClick={() =>
                  run(
                    `/exceptions/${item.id}/decision`,
                    {
                      approved: true,
                      reason:
                        "Reviewed by Finance; current controls were revalidated.",
                    }
                  )
                }
              >
                Approve and settle
              </button>

              {!isDeclining ? (
                <button
                  type="button"
                  className="role-danger"
                  disabled={busy}
                  onClick={() => setDecliningId(item.id)}
                >
                  Decline
                </button>
              ) : (
                <div className="role-decline-form">
                  <label>
                    Decline reason (required)
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={declineReason}
                      placeholder="Explain why this request is being declined..."
                      disabled={busy}
                      onChange={(event) =>
                        setDeclineReasons((current) => ({
                          ...current,
                          [item.id]: event.target.value,
                        }))
                      }
                    />
                  </label>

                  <small className="role-muted">
                    Minimum 5 and maximum 500 characters.
                    {" "}
                    {declineReason.trim().length}/500
                  </small>

                  <div className="role-actions">
                    <button
                      type="button"
                      className="role-danger"
                      disabled={
                        busy ||
                        declineReason.trim().length < 5 ||
                        declineReason.trim().length > 500
                      }
                      onClick={async () => {
                        const reason = declineReason.trim();

                        if (reason.length < 5 || reason.length > 500) {
                          onError(
                            "Decline reason must contain 5 to 500 characters."
                          );
                          return;
                        }

                        const ok = await run(
                          `/exceptions/${item.id}/decision`,
                          {
                            approved: false,
                            reason,
                          }
                        );

                        if (ok) {
                          setDecliningId(null);
                          setDeclineReasons((current) => {
                            const updated = { ...current };
                            delete updated[item.id];
                            return updated;
                          });
                          onDone("Request declined. Finance comment saved.");
                        }
                      }}
                    >
                      Confirm Decline
                    </button>

                    <button
                      type="button"
                      className="role-ghost"
                      disabled={busy}
                      onClick={() => {
                        setDecliningId(null);
                        setDeclineReasons((current) => {
                          const updated = { ...current };
                          delete updated[item.id];
                          return updated;
                        });
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </article>
      );
    })
  )}
</section>
    <section className="role-card"><h2>Invoices</h2>
      {(data.invoices ?? []).length === 0 ? <p className="role-muted">No invoices.</p> : (data.invoices ?? []).map((invoice) => <article key={invoice.id} className="role-row"><div><strong>{invoice.number}</strong><span>{invoice.milestone} · {money(invoice.amount)} · {invoice.status}</span></div>
        <div className="role-actions">
          {invoice.status === "submitted" && <button type="button" className="role-ghost" disabled={busy} onClick={() => run(`/invoices/${invoice.id}/milestone-approval`)}>Approve milestone</button>}
          {invoice.status === "approved" && <button type="button" className="role-primary" disabled={busy} onClick={() => run(`/invoices/${invoice.id}/release`)}>Release escrow</button>}
        </div>
      </article>)}
    </section>
  </>;
  return <>
    <h1>Company wallet</h1>
    <p className="role-muted">Issue funds from the company wallet into an employee or vendor allocation. When an allocation expires, unspent money returns here automatically.</p>
    <Stats items={[["Company wallet", money(data.treasury_balance ?? "0")], ["Allocations", String((data.allocations ?? []).length)], ["Active policies", String(policies.length)]]} />
    {/* <section className="role-card"><h2>Allocate funds</h2>
      <form className="role-form role-form-wide" onSubmit={allocate}>
        <label>Beneficiary<select name="owner" required defaultValue=""><option value="" disabled>Choose person</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>
        <label>Active policy<select name="policy" required defaultValue=""><option value="" disabled>Choose policy</option>{policies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name} · {policy.beneficiary}</option>)}</select></label>
        <label>Amount (₹)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
        <label>Expiry<input name="expiry" type="date" required /></label>
        <button className="role-primary" disabled={busy}>Allocate</button>
      </form>
    </section> */}
    <section className="role-card"><h2>Allocations</h2>
      {(data.allocations ?? []).length === 0 ? <p className="role-muted">No allocations yet.</p> : <table><thead><tr><th>Person</th><th>Policy</th><th>Remaining</th><th>Status</th><th>Expires</th></tr></thead><tbody>
        {(data.allocations ?? []).map((item) => <tr key={item.token_uid}><td>{item.owner}</td><td>{item.policy}</td><td>{money(item.remaining)}</td><td>{item.status}</td><td>{when(item.valid_until)}</td></tr>)}
      </tbody></table>}
    </section>
    {/* <button type="button" className="role-ghost" disabled={busy} onClick={() => { if (window.confirm("Sweep expired allocations now? Unspent balances return to the company wallet.")) void run("/expiry/process"); }}>Sweep expired → company wallet</button> */}
  </>;
}

export function VendorPages({ page, data, busy, run }: { page: string; data: Workspace; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
  const [paymentSearch, setPaymentSearch] = useState("");
  const [qrImage, setQrImage] = useState("");
  const [updatedAt, setUpdatedAt] = useState(() => new Date());
  const active = (data.allocations ?? []).find((item) => item.status === "active");
  const payments = data.payments ?? [];
  const merchant = data.vendor_merchant;
  useEffect(() => { setUpdatedAt(new Date()); }, [data]);
  useEffect(() => {
    if (!data.vendor_qr_payload) {
      setQrImage("");
      return;
    }
    let cancelled = false;
    import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(data.vendor_qr_payload!, { width: 260, margin: 2, color: { dark: "#000000", light: "#ffffff" } }))
      .then((image) => { if (!cancelled) setQrImage(image); })
      .catch(() => { if (!cancelled) setQrImage(""); });
    return () => { cancelled = true; };
  }, [data.vendor_qr_payload]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const ok = await run("/invoices", { token_uid: active.token_uid, invoice_number: values.get("number"), amount: values.get("amount"), milestone: values.get("milestone"), evidence: values.get("evidence") });
    if (ok) form.reset();
  }
  const today = new Date().toDateString();
  const totalReceived = payments.reduce((sum, row) => sum + Number(row.amount), 0);
  const receivedToday = payments.filter((row) => row.created_at && new Date(row.created_at).toDateString() === today)
    .reduce((sum, row) => sum + Number(row.amount), 0);
  const query = paymentSearch.trim().toLowerCase();
  const visiblePayments = payments.filter((row) =>
    !query || [row.id, row.payer_name, row.payer_id, row.description]
      .some((value) => String(value ?? "").toLowerCase().includes(query)));
  const lastPayment = payments[0]?.created_at
    ? new Date(payments[0].created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "None yet";
  const pendingInvoices = (data.invoices ?? []).filter((invoice) => !["released", "refunded", "paid"].includes(invoice.status.toLowerCase())).length;
  if (page === "invoices") {
    return <>
      <div className="role-head"><div><h1>Invoices</h1><p className="role-muted">Submit milestone invoices against your escrow allocation.</p></div></div>
      {active && <section className="role-card"><h2>Submit invoice</h2>
        <form className="role-form" onSubmit={submit}>
          <label>Invoice number<input name="number" required /></label>
          <label>Amount (₹)<input name="amount" type="number" min="0.01" max={active.remaining} step="0.01" required /></label>
          <label>Milestone<input name="milestone" required /></label>
          <label>Evidence<textarea name="evidence" required rows={3} /></label>
          <button className="role-primary" disabled={busy}>Submit invoice</button>
        </form>
      </section>}
      {!active && <p className="role-muted">No active escrow allocation. Ask the organization admin to allocate funds first.</p>}
      <section className="role-card"><h2>Your invoices</h2>
        {(data.invoices ?? []).length === 0 ? <p className="role-muted">No invoices yet.</p> : <table><thead><tr><th>Number</th><th>Milestone</th><th>Amount</th><th>Status</th></tr></thead><tbody>
          {(data.invoices ?? []).map((invoice) => <tr key={invoice.id}><td>{invoice.number}</td><td>{invoice.milestone}</td><td>{money(invoice.amount)}</td><td>{invoice.status}</td></tr>)}
        </tbody></table>}
      </section>
    </>;
  }
  if (page === "history") {
    return <>
      <div className="role-head"><div><h1>Payments</h1><p className="role-muted">Escrow releases and settled payments for this vendor.</p></div></div>
      <section className="role-card"><h2>Payment history ({payments.length})</h2>
        <label className="vendor-search">Search payments<input type="search" placeholder="Payment, payer or description" value={paymentSearch} onChange={(event) => setPaymentSearch(event.target.value)} /></label>
        <VendorPaymentTable rows={visiblePayments} empty={payments.length === 0 ? "No payments received yet." : "No payments match your search."} />
      </section>
    </>;
  }
  return <>
    <div className="role-head">
      <div><h1>{merchant?.name ?? "Vendor dashboard"}</h1><p className="role-muted">Payments received through the e₹ middleware.</p></div>
      <span className="role-pill"><span className="vendor-live-dot" /> Live · updated {updatedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span>
    </div>
    {merchant && merchant.status !== "Verified" && <p className="role-alert bad">Your merchant account is {merchant.status.toLowerCase()}. QR payments will be declined until Finance approves it.</p>}
    {!merchant && <p className="role-alert bad">This vendor account does not have a merchant profile yet. Ask your organization admin to add the vendor account.</p>}
    <Stats items={[
      ["Total received", money(totalReceived)],
      ["Successful payments", String(payments.filter((row) => row.status === "settled").length)],
      ["Received today", money(receivedToday)],
      ["Last payment", lastPayment],
    ]} />
    <div className="vendor-dashboard-grid">
      <section className="role-card"><h2>Merchant details</h2>
        <dl className="role-details">
          <div><dt>Vendor ID</dt><dd>{data.id}</dd></div>
          <div><dt>Status</dt><dd><span className={`role-badge ${merchant?.payable ? "ok" : "wait"}`}>{merchant?.status ?? "Profile unavailable"}</span></dd></div>
          <div><dt>Category</dt><dd>{merchant?.category_label ?? "—"}{merchant?.mcc ? ` (MCC ${merchant.mcc})` : ""}</dd></div>
          <div><dt>Location</dt><dd>{[merchant?.city, merchant?.pin_code].filter(Boolean).join(" · ") || "—"}</dd></div>
          {merchant?.lat != null && merchant.lng != null && <div><dt>Coordinates</dt><dd>{merchant.lat.toFixed(5)}, {merchant.lng.toFixed(5)}</dd></div>}
          <div><dt>UPI ID</dt><dd>{merchant?.upi_vpa ?? "—"}</dd></div>
          <div><dt>Receiving account</dt><dd>{merchant?.receiving_account ?? "Available after approval"}</dd></div>
          <div><dt>Account balance</dt><dd><strong>{money(data.account_balance ?? "0")}</strong></dd></div>
          {merchant?.verified_at && <div><dt>Verified</dt><dd>{when(merchant.verified_at)}</dd></div>}
          <div><dt>Organization</dt><dd>{data.organization ?? "—"}</dd></div>
          <div><dt>Active allocation</dt><dd>{active ? `${active.policy} · ${money(active.remaining)}` : "None"}</dd></div>
        </dl>
      </section>
      <section className="role-card vendor-qr-card"><h2>Your payment QR code</h2>
        {qrImage ? <img src={qrImage} alt={`Payment QR code for ${merchant?.name ?? data.name}`} className="vendor-qr-image" /> : <div className="vendor-qr-placeholder">QR code unavailable</div>}
        <p className="role-muted">Employees can scan this code in their app. Payment amount and approval are handled by the server.</p>
        {qrImage && <a className="role-ghost vendor-download" href={qrImage} download={`${merchant?.code ?? `vendor-${data.id}`}-qr.png`}>Download QR code</a>}
      </section>
    </div>
    <section className="role-card"><h2>Recent invoices</h2>
      {(data.invoices ?? []).length === 0 ? <p className="role-muted">No invoices submitted yet.</p> : <table><thead><tr><th>Number</th><th>Milestone</th><th>Amount</th><th>Status</th></tr></thead><tbody>
        {(data.invoices ?? []).slice(0, 5).map((invoice) => <tr key={invoice.id}><td>{invoice.number}</td><td>{invoice.milestone}</td><td>{money(invoice.amount)}</td><td>{invoice.status}</td></tr>)}
      </tbody></table>}
    </section>
    <section className="role-card"><h2>Payment history ({payments.length})</h2>
      <label className="vendor-search">Search payments<input type="search" placeholder="Payment, payer or description" value={paymentSearch} onChange={(event) => setPaymentSearch(event.target.value)} /></label>
      <VendorPaymentTable rows={visiblePayments} empty={payments.length === 0 ? "No payments received yet." : "No payments match your search."} />
    </section>
  </>;
}

function VendorPaymentTable({ rows, empty }: { rows: Tx[]; empty: string }) {
  if (rows.length === 0) return <p className="role-muted">{empty}</p>;
  return <div className="role-table-scroll" role="region" aria-label="Vendor payment history" tabIndex={0}>
    <table><thead><tr><th>Payment</th><th>Paid by</th><th>Description</th><th>Amount</th><th>Received</th></tr></thead><tbody>
      {rows.map((row) => <tr key={row.id}>
        <td><strong>#{row.id}</strong><small className="role-muted">{row.status}</small></td>
        <td>{row.payer_name ?? "Company"}<small className="role-muted">{row.payer_id ?? "Company escrow"}</small></td>
        <td>{row.description || <span className="role-muted">—</span>}</td>
        <td>{money(row.amount)}</td>
        <td>{when(row.created_at)}</td>
      </tr>)}
    </tbody></table>
  </div>;
}

