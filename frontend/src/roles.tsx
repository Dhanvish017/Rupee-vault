import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import "./roles.css";
import { ThemeToggle } from "./theme";
import { useAutoDismiss } from "./useAutoDismiss";

const API = import.meta.env.VITE_API_URL ?? "/api";

type SessionUser = { full_name: string; email: string; role: string; organization_name?: string | null };
type Person = { id: number; name: string; email: string; role: string; status: string; created_at: string | null; credentials_immutable?: boolean };
type MerchantRow = {
  id: number; code: string; name: string; mcc?: string | null; category?: string; category_label?: string;
  location?: string; city?: string | null; address?: string | null;
  lat?: number | null; lng?: number | null; status: string;
  pin_code?: string | null; upi_vpa?: string | null; receiving_account?: string | null; verified_at?: string | null;
  provider_merchant_id?: string | null; verification_status?: string; company_approval?: string;
  is_active?: boolean; payable?: boolean; mcc_channel_verified?: boolean; mcc_note?: string;
  payment_provider?: string | null; data_source?: string | null; simulated?: boolean;
};
type PolicyRow = {
  id: number; name: string; status: string; beneficiary_id: number | null; beneficiary: string;
  budget: string; budget_remaining: string; max_transaction: string; merchant_ids: string[];
  allowed_mcc: string[]; valid_until: string | null; milestone_required: boolean;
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
type ExceptionRow = { id: number; status: string; justification: string; amount: string; reason: string | null; to_account: string };
type Workspace = {
  id: number; role: string; name: string; email: string; organization: string | null;
  users?: Person[]; merchants?: MerchantRow[]; policies?: PolicyRow[]; transactions?: Tx[];
  audit?: AuditRow[]; ledger_valid?: boolean; ledger_checked?: number;
  merchant_history?: MerchantHistoryRow[];
  wallet?: { balance: string; spendable: string; allocations: Allocation[] }; payments?: Tx[];
  treasury_balance?: string; allocations?: Allocation[]; exceptions?: ExceptionRow[]; invoices?: InvoiceRow[];
  balance?: string;
  account_balance?: string;
  vendor_merchant?: MerchantRow | null; vendor_qr_payload?: string | null;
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
      { id: "rules", label: "Rule Engine" },
      { id: "merchants", label: "Merchants" },
      { id: "ledger", label: "Ledger Explorer" },
    ]
    : user.role === "finance"
      ? [{ id: "home", label: "Treasury" }, { id: "approvals", label: "Approvals" }, { id: "history", label: "History" }]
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
    {data && user.role === "finance" && <FinanceHome page={page} data={data} busy={busy} run={run} token={token} onDone={(message) => { setNotice(message); load(); }} onError={setError} />}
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
  if (page === "rules") return <RuleEngine people={users.filter((person) => person.role === "employee" || person.role === "vendor")} merchants={merchants} busy={busy} run={run} />;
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

function VendorAdmin({ vendors, busy, run }: { vendors: Person[]; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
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

function RuleEngine({ people, merchants, busy, run }: {
  people: Person[]; merchants: MerchantRow[]; busy: boolean;
  run: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const verified = merchants.filter((merchant) => merchant.status === "Verified");
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const beneficiaryIds = people.map((person) => person.id);
    const selected = verified.filter((merchant) => values.getAll("merchants").includes(merchant.code));
    const ok = await run("/policies", {
      name: values.get("name"),
      beneficiary_ids: beneficiaryIds,
      beneficiary_id: beneficiaryIds[0],
      merchant_ids: selected.map((merchant) => merchant.code),
      blocked_merchant_ids: [],
      allowed_mcc: [...new Set(selected.map((merchant) => merchant.mcc).filter(Boolean))],
      budget: values.get("budget"),
      max_transaction: values.get("budget"),
      total_per_employee_cap: values.get("budget"),
      valid_from: new Date(`${values.get("from")}T00:00:00+05:30`).toISOString(),
      valid_until: new Date(`${values.get("until")}T23:59:59+05:30`).toISOString(),
      milestone_required: false,
      events_required: false,
      required_events: [],
      auto_return_on_expiry: true,
      timezone: "Asia/Kolkata",
      weekly_window: null,
      geofence: null,
    });
    if (ok) form.reset();
  }
  const today = new Date().toISOString().slice(0, 10);
  return <>
    <h1>Rule Engine</h1>
    <section className="role-card"><h2>New policy</h2>
      <form className="role-form role-form-wide" onSubmit={add}>
        <label>Name<input name="name" required minLength={2} /></label>
        <label>Total / employee cap (₹)<input name="budget" type="number" min="0.01" step="0.01" required /></label>
        <label>Valid from<input name="from" type="date" required defaultValue={today} /></label>
        <label>Valid until<input name="until" type="date" required /></label>
        <fieldset><legend>Allowed merchants (WHERE)</legend>
          {verified.length === 0 ? <p className="role-muted">Verify a merchant before an employee policy can use it.</p> : verified.map((merchant) => <label key={merchant.id} className="role-check"><input type="checkbox" name="merchants" value={merchant.code} />{merchant.name} · {merchant.code}</label>)}
        </fieldset>
        <button className="role-primary" disabled={busy}>Submit policy</button>
      </form>
    </section>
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

function QrScanner({ onCode, onError }: { onCode: (value: string) => void; onError: (message: string) => void }) {
  const onCodeRef = useRef(onCode);
  const onErrorRef = useRef(onError);
  onCodeRef.current = onCode;
  onErrorRef.current = onError;
  useEffect(() => {
    let stopped = false;
    let scanner: { stop: () => Promise<void>; isScanning: boolean; clear: () => void } | null = null;
    import("html5-qrcode").then(({ Html5Qrcode }) => {
      if (stopped) return;
      const next = new Html5Qrcode("employee-qr-reader", false);
      scanner = next;
      return next.start({ facingMode: "environment" }, { fps: 8, qrbox: { width: 220, height: 220 } }, (text) => {
        if (stopped) return;
        stopped = true;
        next.stop().catch(() => {}).finally(() => onCodeRef.current(text));
      }, () => {});
    }).catch(() => onErrorRef.current("Camera scanning needs this page on localhost and permission to use the camera. Choose an allowed merchant instead."));
    return () => {
      stopped = true;
      if (scanner?.isScanning) scanner.stop().then(() => scanner?.clear()).catch(() => {});
    };
  }, []);
  return <div id="employee-qr-reader" className="role-qr-reader" />;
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

function FinanceHome({ page, data, busy, run, token, onDone, onError }: {
  page: string; data: Workspace; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean>;
  token: string; onDone: (message: string) => void; onError: (message: string) => void;
}) {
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
  if (page === "history") return <>
    <h1>Approval history</h1>
    <p className="role-muted">Approved and declined merchant decisions for your organization.</p>
    <section className="role-card"><h2>Merchant decisions</h2>
      {(data.merchant_history ?? []).length === 0
        ? <p className="role-muted">No merchant approval decisions have been recorded yet.</p>
        : <div className="role-table-scroll" role="region" aria-label="Merchant approval history" tabIndex={0}>
          <table><thead><tr><th>Merchant</th><th>Code</th><th>Decision</th><th>Reviewed by</th><th>Date</th></tr></thead><tbody>
            {(data.merchant_history ?? []).map((item) => <tr key={item.id}><td>{item.merchant_name}</td><td>{item.merchant_code}</td><td><span className={`role-badge ${item.decision === "Approved" ? "ok" : "off"}`}>{item.decision}</span></td><td>{item.actor}</td><td>{when(item.created_at)}</td></tr>)}
          </tbody></table>
        </div>}
    </section>
  </>;
  if (page === "approvals") return <>
    <h1>Approvals</h1>
    <section className="role-card"><h2>Policies waiting</h2>
      {(data.policies ?? []).filter((policy) => policy.status === "pending").length === 0 ? <p className="role-muted">No policies are waiting.</p> : (data.policies ?? []).filter((policy) => policy.status === "pending").map((policy) => <article key={policy.id} className="role-row"><div><strong>{policy.name}</strong><span>{policy.beneficiary} · {money(policy.budget)}</span></div><button type="button" className="role-primary" disabled={busy} onClick={() => run(`/policies/${policy.id}/approval`)}>Approve</button></article>)}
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
    <section className="role-card"><h2>Exception requests</h2>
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
    <section className="role-card"><h2>Allocate funds</h2>
      <form className="role-form role-form-wide" onSubmit={allocate}>
        <label>Beneficiary<select name="owner" required defaultValue=""><option value="" disabled>Choose person</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>
        <label>Active policy<select name="policy" required defaultValue=""><option value="" disabled>Choose policy</option>{policies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name} · {policy.beneficiary}</option>)}</select></label>
        <label>Amount (₹)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
        <label>Expiry<input name="expiry" type="date" required /></label>
        <button className="role-primary" disabled={busy}>Allocate</button>
      </form>
    </section>
    <section className="role-card"><h2>Allocations</h2>
      {(data.allocations ?? []).length === 0 ? <p className="role-muted">No allocations yet.</p> : <table><thead><tr><th>Person</th><th>Policy</th><th>Remaining</th><th>Status</th><th>Expires</th></tr></thead><tbody>
        {(data.allocations ?? []).map((item) => <tr key={item.token_uid}><td>{item.owner}</td><td>{item.policy}</td><td>{money(item.remaining)}</td><td>{item.status}</td><td>{when(item.valid_until)}</td></tr>)}
      </tbody></table>}
    </section>
    <button type="button" className="role-ghost" disabled={busy} onClick={() => { if (window.confirm("Sweep expired allocations now? Unspent balances return to the company wallet.")) void run("/expiry/process"); }}>Sweep expired → company wallet</button>
  </>;
}

function VendorPages({ page, data, busy, run }: { page: string; data: Workspace; busy: boolean; run: (path: string, body?: object, method?: string) => Promise<boolean> }) {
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

