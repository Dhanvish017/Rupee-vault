// import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { RoleShell } from "./roles";
import { ThemeToggle } from "./theme";
import { useAutoDismiss } from "./useAutoDismiss";

const API = import.meta.env.VITE_API_URL ?? "/api";
const API_UNREACHABLE = `Cannot reach the API at ${API.replace(/\/api$/, "")}. Start the backend (uvicorn app.main:app --reload) and try again.`;
type User = {
  id: number; email: string; full_name: string; role: string; organization_id: number | null;
  organization_name?: string | null; credentials_immutable?: boolean;
};
type Transaction = {
  id: number; kind: string; amount: string; from_account: string; to_account: string;
  status: string; reason: string | null; created_at: string; record_hash: string;
};
type PolicyItem = { id: number; name: string; status: string; config: { beneficiary_id?: number; allowed_mcc?: string[]; merchant_ids?: string[]; milestone_required?: boolean; budget?: string } };
type Merchant = { id: number; merchant_code: string; name: string; mcc: string; verified: boolean };
type MerchantType = { mcc: string; category: string; description: string };
type Employee = { id: number; email: string; full_name: string; role: string; is_active: boolean };
type AuditItem = { id: number; action: string; object_type: string; object_id: string; actor_name: string; organization_name?: string | null; created_at: string };
type Organization = { id: number; name: string; status: string; plan: string; cin_number?: string | null; gst_number?: string | null };
type OrgAdminRow = { id: number; full_name: string; email: string; organization_name: string; password: string | null };
type ExceptionItem = {
  id: number; transaction_id: number; requester_id: number; justification: string;
  decision_reason: string | null; status: string; transaction: Transaction;
};
type TokenItem = { token_uid: string; owner_id: number; policy: string; remaining: string; status: string; valid_until: string };
type Invoice = {
  id: number; invoice_number: string; amount: string; milestone: string; evidence: string;
  status: string; milestone_approved: boolean;
};
type PlatformOrganization = { id: number; name: string; plan: string; users: number; status: string };
type PlatformWeek = {
  date: string; label: string; count: number;
  amount?: string; rejected?: number; escrow?: number; exceptions?: number;
};
type PlatformSnapshot = {
  organization_count: number; payments_this_month: number; subscription_billed: boolean; services_up: boolean;
  organizations: PlatformOrganization[]; uptime_minutes: number; ledger_balanced: boolean; audit_chain_intact: boolean;
  failed_logins_today: number; payments_this_week: PlatformWeek[];
};
type Dashboard = {
  total_issued: string; total_spent: string; available_balance: string; rejected_attempts: number;
  expired_funds: string; escrow_balance: string; verification: { valid: boolean; checked?: number };
  recent_transactions: Transaction[];
  platform?: PlatformSnapshot;
};

async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  const timeoutMs = path === "/auth/me" ? 8000 : 20000;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      signal: init.signal ?? controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (reason) {
    if (reason instanceof DOMException && reason.name === "AbortError") {
      throw new Error(API_UNREACHABLE);
    }
    throw new Error(API_UNREACHABLE);
  } finally {
    window.clearTimeout(timer);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok && response.status !== 202) {
    const detail = data?.detail ?? data?.message ?? data?.code;
    if (response.status === 401) throw new Error("Your session has expired. Please sign in again.");
    if (response.status === 429) throw new Error("Too many requests. Wait a moment and try again.");
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status}).`);
  }
  return data as T;
}

const todayInput = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};
const shortAccount = (account: string) =>
  account.replace(/^(token|escrow):([0-9a-f]{8})[0-9a-f-]{20,}([0-9a-f]{4})$/i, "$1:$2…$3");

const homePage: Record<string, string> = {
  employee: "Overview",
  vendor: "Invoices & escrow",
  finance: "Approvals",
  org_admin: "Organization",
  super_admin: "Organization",
};

function openPage(page: string) {
  const slug = page.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  const next = `#/${slug}`;
  if (location.hash !== next) history.replaceState(null, "", next);
}

const roleGuides: Record<string, { title: string; steps: string[] }> = {
  employee: {
    title: "Try the expense controls",
    steps: [
      "Below, pay Northstar Air, Northstar Hotels or Northstar Cabs — these match your travel policy and settle instantly.",
      "Now try \"Unapproved Retail Demo\". The payment is rejected with the exact policy reason.",
      "Open Transactions and use \"Request review\" on the rejected attempt. Finance can approve it as a one-time exception.",
    ],
  },
  finance: {
    title: "Your approval queues",
    steps: [
      "Open Approvals to verify merchants, approve policies, settle one-time exceptions, and retire a policy.",
      "Approving an exception re-runs identity, budget, limit, validity and merchant checks before any money moves.",
      "Invoices & escrow: approve a vendor milestone, then release (or refund) the escrow.",
      "\"Process expired balances\" returns any lapsed allocation to the simulated treasury. Audit log shows who did each step.",
    ],
  },
  org_admin: {
    title: "Set up spending rules",
    steps: [
      "Organization → add employees, vendors and merchants (new merchants need Finance verification).",
      "Create an expense policy: pick the beneficiary, budget, limits, dates and the allowed merchant types.",
      "After Finance approves the policy, allocate a simulated balance to the beneficiary. Turn off a person's access from the People list when they leave.",
    ],
  },
  vendor: {
    title: "Get paid from escrow",
    steps: [
      "Invoices & escrow → submit an invoice with the milestone and delivery evidence.",
      "Finance approves the milestone and releases the escrow; the settlement appears in Transactions.",
    ],
  },
  super_admin: {
    title: "Platform view",
    steps: [
      "Organization → add a local organization, then give it an admin who can sign in with a temporary password.",
      "Subscriptions → change the plan label or suspend an organization.",
      "Audit log → see who changed organizations, admins, subscriptions, and each organization's records.",
    ],
  },
};

const money = (value: string | number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value));
const roleName: Record<string, string> = {
  super_admin: "Super Admin", org_admin: "Organization Admin", employee: "Employee",
  vendor: "Vendor", finance: "Finance",
};
const merchantTypes: MerchantType[] = [
  { mcc: "3000", category: "Airlines & travel", description: "Airlines (MCC 3000–3308)" },
  { mcc: "4111", category: "Transportation", description: "Commuter transport and ferries" },
  { mcc: "4814", category: "Utilities & telecommunications", description: "Telecommunication services" },
  { mcc: "5411", category: "Retail & essentials", description: "Grocery stores and supermarkets" },
  { mcc: "5541", category: "Retail & essentials", description: "Fuel stations" },
  { mcc: "5542", category: "Retail & essentials", description: "Automated fuel dispensers" },
  { mcc: "5812", category: "Food & dining", description: "Eating places and restaurants" },
  { mcc: "6012", category: "Financial services", description: "Financial institutions" },
  { mcc: "7011", category: "Travel & lodging", description: "Hotels and motels" },
  { mcc: "7995", category: "Entertainment", description: "Gaming, betting, and casinos" },
  { mcc: "8220", category: "Education", description: "Colleges and universities" },
  { mcc: "8398", category: "Social services", description: "Charitable and social service organizations" },
  { mcc: "9311", category: "Government", description: "Tax payments" },
];

function merchantType(mcc: string): MerchantType {
  const knownType = merchantTypes.find((type) => type.mcc === mcc);
  if (knownType) return knownType;
  const code = Number(mcc);
  const industryRanges = [
    { min: 1, max: 1499, category: "Agricultural services", description: "Agricultural services" },
    { min: 1500, max: 2999, category: "Contracted services & construction", description: "Contracted services and construction" },
    { min: 3000, max: 3999, category: "Lodging & car rentals", description: "Lodging, hotels, and car rentals" },
    { min: 4000, max: 4799, category: "Transportation", description: "Transportation services" },
    { min: 4800, max: 4999, category: "Utilities & telecommunications", description: "Utility services" },
    { min: 5000, max: 5599, category: "Retail & essentials", description: "Retail outlet services" },
    { min: 5600, max: 5699, category: "Clothing & apparel", description: "Clothing and apparel stores" },
    { min: 5700, max: 7299, category: "Miscellaneous services", description: "Miscellaneous stores and services" },
    { min: 7300, max: 7999, category: "Business & personal services", description: "Business and personal services" },
    { min: 8000, max: 8999, category: "Professional services", description: "Professional services" },
    { min: 9000, max: 9999, category: "Government", description: "Government and tax services" },
  ].find((range) => code >= range.min && code <= range.max);
  return {
    mcc, category: industryRanges?.category ?? "Other merchant types",
    description: `${industryRanges?.description ?? "Other merchant category"} · MCC ${mcc}`,
  };
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("erupeer-token") ?? "");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [active, setActive] = useState("Overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useAutoDismiss(notice, setNotice);
  useAutoDismiss(error, setError);

  useEffect(() => {
    if (!mobileNavOpen) return;
    // const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileNavOpen(false); };
    const onKey = (event: globalThis.KeyboardEvent) => {
  if (event.key === "Escape") setMobileNavOpen(false);
};
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [mobileNavOpen]);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionTotal, setTransactionTotal] = useState(0);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [policies, setPolicies] = useState<PolicyItem[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionItem[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({ search: "", status: "", start_date: "", end_date: "" });
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState(0);
  const routed = useRef(false);

  const load = useCallback(async (currentToken: string, currentUser: User) => {
    const orgContext = currentUser.role !== "super_admin";
    const params = new URLSearchParams({ offset: String(page * 10), limit: "10" });
    if (appliedFilters.search) params.set("search", appliedFilters.search);
    if (appliedFilters.status) params.set("status", appliedFilters.status);
    if (appliedFilters.start_date) params.set("start_date", appliedFilters.start_date);
    if (appliedFilters.end_date) params.set("end_date", appliedFilters.end_date);
    const canAudit = currentUser.role === "finance" || currentUser.role === "org_admin" || currentUser.role === "super_admin";
    const [stats, ledger, tokenList, merchantList, invoiceList, policyList, employeeList, exceptionList, organizationList, auditList] = await Promise.all([
      api<Dashboard>("/dashboard", currentToken),
      api<{ items: Transaction[]; total: number }>(`/transactions?${params}`, currentToken),
      orgContext ? api<TokenItem[]>("/tokens", currentToken) : Promise.resolve([] as TokenItem[]),
      orgContext ? api<typeof merchants>("/merchants", currentToken) : Promise.resolve([] as typeof merchants),
      currentUser.role === "vendor" || currentUser.role === "finance" || currentUser.role === "org_admin"
        ? api<Invoice[]>("/invoices", currentToken) : Promise.resolve([] as Invoice[]),
      orgContext ? api<PolicyItem[]>("/policies", currentToken) : Promise.resolve([] as PolicyItem[]),
      currentUser.role === "org_admin" || currentUser.role === "finance"
        ? api<Employee[]>("/employees", currentToken) : Promise.resolve([] as Employee[]),
      currentUser.role === "employee" || currentUser.role === "finance"
        ? api<ExceptionItem[]>("/exceptions", currentToken) : Promise.resolve([] as ExceptionItem[]),
      currentUser.role === "super_admin"
        ? api<Organization[]>("/organizations", currentToken) : Promise.resolve([] as Organization[]),
      canAudit ? api<AuditItem[]>("/audit", currentToken) : Promise.resolve([] as AuditItem[]),
    ]);
    setDashboard(stats);
    setTransactions(ledger.items);
    setTransactionTotal(ledger.total);
    setTokens(tokenList);
    setMerchants(merchantList);
    setInvoices(invoiceList);
    setPolicies(policyList);
    setEmployees(employeeList);
    setExceptions(exceptionList);
    setOrganizations(organizationList);
    setAudit(auditList);
    setUser(currentUser);
  }, [page, appliedFilters]);

  useEffect(() => {
    if (!token) return;
    const requested = token;
    let active = true;
    api<User>("/auth/me", requested)
      .then((currentUser) => {
        if (!active) return;
        setError("");
        if (!routed.current) {
          routed.current = true;
          const page = currentUser.role === "super_admin" ? homePage.super_admin : "Overview";
          if (currentUser.role === "super_admin") {
            setActive(page);
            openPage(page);
          }
        }
        if (currentUser.role !== "super_admin") {
          setUser(currentUser);
          return;
        }
        return load(requested, currentUser);
      })
      .catch((reason: Error) => {
        if (!active || localStorage.getItem("erupeer-token") !== requested) return;
        setError(reason.message);
        // Expired sessions, or an unreachable API during sign-in, should not leave
        // the user stuck on "Signing you in…".
        if (
          reason.message.startsWith("Your session has expired")
          || reason.message.startsWith("Cannot reach the API")
        ) {
          localStorage.removeItem("erupeer-token");
          setToken("");
        }
      });
    return () => { active = false; };
  }, [token, load, retry]);

  useEffect(() => {
    if (user?.role === "super_admin" && (active === "Platform" || active === "Organizations" || active === "Admins" || active === "Treasury")) {
      setActive("Organization");
      openPage("Organization");
    }
  }, [user, active]);

  const refresh = async () => {
    if (!token || !user) return;
    setError("");
    try { await load(token, user); } catch (reason) { setError((reason as Error).message); }
  };

  function logout() {
    localStorage.removeItem("erupeer-token");
    setToken("");
    setUser(null);
    setError("");
    setDashboard(null);
    setActive("Overview");
    setMobileNavOpen(false);
    setPasswordOpen(false);
    routed.current = false;
    history.replaceState(null, "", location.pathname);
  }

  async function action(path: string, body?: object, method = "POST", options: { confirm?: string; success?: string } = {}): Promise<boolean> {
    if (options.confirm && !window.confirm(options.confirm)) return false;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await api(path, token, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setNotice(options.success ?? "Action completed successfully.");
      if (user) await load(token, user);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return true;
    } catch (reason) { setError((reason as Error).message); window.scrollTo({ top: 0, behavior: "smooth" }); }
    finally { setWorking(false); }
    return false;
  }

  async function filterTransactions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setAppliedFilters({
      search: search.trim(),
      status: statusFilter,
      start_date: startDate ? new Date(`${startDate}T00:00:00`).toISOString() : "",
      end_date: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : "",
    });
  }

  if (token && !user && !error) {
    return <main className="login-page">
      <header className="bank-bar">
        <div className="brand bank-brand"><span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>DIGITAL RUPEE</small></span></div>
        <div className="bank-bar-actions">
          <span className="bank-bar-label">Corporate expense control</span>
        </div>
      </header>
      <ThemeToggle />
      <div className="login-layout login-layout-single">
        <section className="login-card"><h1>Signing you in…</h1><p className="muted">Checking your account and opening the right workspace.</p></section>
      </div>
      <footer className="bank-foot">Local simulation only. This is not a real banking service.</footer>
    </main>;
  }
  if (token && !user && error) {
    return <main className="login-page">
      <header className="bank-bar">
        <div className="brand bank-brand"><span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>DIGITAL RUPEE</small></span></div>
        <div className="bank-bar-actions">
          <span className="bank-bar-label">Corporate expense control</span>
        </div>
      </header>
      <ThemeToggle />
      <div className="login-layout login-layout-single">
        <section className="login-card">
          <h1>Couldn't load your workspace</h1>
          <div className="alert error" role="alert">{error}</div>
          <div className="export-buttons">
            <button className="button primary" onClick={() => { setError(""); setRetry((value) => value + 1); }}>Try again</button>
            <button className="button secondary" onClick={logout}>Sign in as someone else</button>
          </div>
        </section>
      </div>
      <footer className="bank-foot">Local simulation only. This is not a real banking service.</footer>
    </main>;
  }
  if (!token || !user) {
    return <Login onSuccess={(accessToken) => {
      localStorage.setItem("erupeer-token", accessToken);
      routed.current = false;
      setMobileNavOpen(false);
      setError("");
      setUser(null);
      setToken(accessToken);
    }} />;
  }
  if (user.role !== "super_admin") {
    return <RoleShell user={user} token={token} onLogout={logout} />;
  }

  const orgLabel = user.organization_name ?? "Platform administration";
  const navigation = ["Overview", "Transactions", "Organization", "Subscriptions", "Audit log"];

  return (
    <div className="app-shell">
      <ThemeToggle />
      <header className="bank-bar">
        <a className="brand bank-brand" href="#" aria-label="Project E-Rupee home">
          <span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>DIGITAL RUPEE</small></span>
        </a>
        <div className="bank-bar-actions">
          <div className="profile">
            <div className="avatar" aria-hidden="true">{user.full_name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div>
            <div className="profile-copy"><strong>{user.full_name}</strong><small>{roleName[user.role] ?? user.role}</small></div>
            {!user.credentials_immutable && (
              <button className="quiet-button" onClick={() => setPasswordOpen((open) => !open)}>{passwordOpen ? "Close" : "Password"}</button>
            )}
            <button className="quiet-button" onClick={logout}>Sign out</button>
          </div>
          <button
            className="mobile-menu-toggle"
            type="button"
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileNavOpen}
            aria-controls="primary-navigation"
            onClick={() => setMobileNavOpen((isOpen) => !isOpen)}
          >
            <span /><span /><span />
          </button>
        </div>
      </header>
      <div className={`workspace${mobileNavOpen ? " nav-open" : ""}`}>
      {mobileNavOpen && <button type="button" className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <aside className={`sidebar ${mobileNavOpen ? "mobile-nav-open" : ""}`}>
        <p className="nav-caption">SERVICES</p>
        <nav id="primary-navigation" aria-label="Main navigation">
          {navigation.map((item) => <button key={item} className={`nav-item ${active === item ? "selected" : ""}`} aria-current={active === item ? "page" : undefined} onClick={() => { setActive(item); openPage(item); setMobileNavOpen(false); }}>
            <span className="nav-dot" aria-hidden="true" />{item}
          </button>)}
        </nav>
        <div className="sidebar-foot">
          <span className="simulation-badge"><span /> SIMULATION</span>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="page-title" key={active}><span className="eyebrow">{orgLabel.toUpperCase()}</span><h1>{active}</h1></div>
        </header>
        <div className="content">
          {passwordOpen && <PasswordPanel working={working} action={action} onClose={() => setPasswordOpen(false)} />}
          {error && <div className="alert error" role="alert">{error}</div>}
          {notice && <div className="alert success" role="status">{notice}</div>}
          <div className="page-stage" key={active === "Overview" && !dashboard ? "Overview-loading" : active}>
          {active === "Overview" && !dashboard && <p className="empty">Loading your workspace…</p>}
          {active === "Overview" && dashboard && <Overview dashboard={dashboard} user={user} tokens={tokens} policies={policies} merchants={merchants} working={working}
            onOpen={(page) => { setActive(page); openPage(page); }}
            onVerify={() => action("/expiry/process", undefined, "POST", {
              confirm: "Process expired balances now? Any allocation past its validity date will be closed and its remaining balance returned to the simulated treasury. This is recorded in the ledger and cannot be undone.",
              success: "Expiry processed. Any returned balances are recorded as expiry_return transactions.",
            })} onRefresh={refresh} />}
          {active === "Transactions" && <section className="panel">
            <div className="panel-heading"><div><h2>Transaction history</h2><p>Search and filter signed ledger activity.</p></div></div>
            <form className="filters" onSubmit={filterTransactions}>
              <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Merchant, account, reason" /></label>
              <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="settled">Settled</option><option value="rejected">Rejected</option></select></label>
              <label>From<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
              <label>To<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
              <button className="button secondary" type="submit">Apply filters</button>
            </form>
            <TransactionTable rows={transactions} />
            <div className="pagination"><span>{transactionTotal} records</span><div>
              <button className="button secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button>
              <span> Page {page + 1} </span>
              <button className="button secondary" disabled={(page + 1) * 10 >= transactionTotal} onClick={() => setPage((value) => value + 1)}>Next</button>
            </div></div>
          </section>}
          {active === "Approvals" && <div className="stack-layout">
          <section className="panel"><div className="panel-heading"><div><h2>Merchant verification</h2><p>Unverified merchants cannot receive policy-authorized payments.</p></div></div>
            {merchants.filter((merchant) => !merchant.verified).length === 0 ? <p className="empty">All registered merchants are verified.</p> :
              merchants.filter((merchant) => !merchant.verified).map((merchant) => <article className="exception-card" key={merchant.id}><div><strong>{merchant.name}</strong><span>{merchant.merchant_code} · MCC {merchant.mcc}</span></div><button className="button secondary" disabled={working} onClick={() => action(`/merchants/${merchant.id}/verify`, undefined, "PATCH", { success: `${merchant.name} is verified and can be added to policies.` })}>Verify merchant</button></article>)}
          </section>
          <section className="panel"><div className="panel-heading"><div><h2>Policy approval queue</h2><p>Organization Admin policies stay pending until you approve them. Retiring an active policy stops new payments; history stays in the ledger.</p></div></div>
            {policies.filter((policy) => policy.status === "pending").length === 0
              ? <p className="empty">No policies are waiting for approval.</p>
              : policies.filter((policy) => policy.status === "pending").map((policy) => <article className="exception-card" key={policy.id}><div><strong>{policy.name}</strong><span>Pending activation</span></div><button className="button primary" disabled={working} onClick={() => action(`/policies/${policy.id}/approval`, undefined, "POST", { success: `"${policy.name}" is active. Funds can now be allocated against it.` })}>Approve policy</button></article>)}
            {policies.filter((policy) => policy.status !== "pending").map((policy) => <article className="exception-card" key={policy.id}><div><strong>{policy.name}</strong><span className={`status ${policy.status}`}>{policy.status}</span></div>
              <button className="button secondary" disabled={working} onClick={() => {
                const next = policy.status === "active" ? "inactive" : "active";
                void action(`/policies/${policy.id}/status`, { status: next }, "POST", {
                  confirm: next === "inactive" ? `Retire "${policy.name}"? New payments against it will be declined. Existing ledger records stay.` : `Make "${policy.name}" active again?`,
                  success: next === "inactive" ? `"${policy.name}" retired.` : `"${policy.name}" is active again.`,
                });
              }}>{policy.status === "active" ? "Retire" : "Reactivate"}</button>
            </article>)}
          </section>
          <section className="panel"><div className="panel-heading"><div><h2>Payment exception requests</h2><p>Approvals still enforce identity, token, validity, budget, limit, and verified merchant checks.</p></div></div>
            {exceptions.length === 0 ? <p className="empty">No exception requests are awaiting review.</p> : exceptions.map((item) => <article className="exception-card" key={item.id}>
              <div><strong>Rejected attempt #{item.transaction_id} · {money(item.transaction.amount)}</strong><span>{item.transaction.reason} · {item.justification}</span><small className={`status ${item.status}`}>{item.status}</small></div>
              {item.status === "pending" && <div className="invoice-actions">
                <button className="button primary" disabled={working} onClick={() => action(`/exceptions/${item.id}/decision`, { approved: true, reason: "Reviewed by Finance; current controls were revalidated." }, "POST", {
                  confirm: `Approve and settle ${money(item.transaction.amount)} to ${item.transaction.to_account}? Identity, token, validity, budget, limit and merchant-verification checks still apply.`,
                  success: "Exception approved and settled.",
                })}>Approve &amp; settle</button>
                <button className="button secondary" disabled={working} onClick={() => {
                  const reason = window.prompt("Reason for declining (shown to the employee):", "Declined after Finance review.");
                  if (reason === null || reason.trim().length < 3) return;
                  void action(`/exceptions/${item.id}/decision`, { approved: false, reason: reason.trim() }, "POST", { success: "Exception declined." });
                }}>Decline</button>
              </div>}
            </article>)}
          </section>
          </div>}
          {active === "Audit log" && <AuditPanel rows={audit} platform />}
          {active === "Invoices & escrow" && <InvoicesPanel user={user} invoices={invoices} tokens={tokens} working={working} action={action} />}
          {(active === "Organization" || active === "Organizations" || active === "Admins" || active === "Platform") && <PlatformPanel section="organization" organizations={organizations} working={working} action={action} token={token} />}
          {active === "Subscriptions" && <PlatformPanel section="subscriptions" organizations={organizations} working={working} action={action} token={token} />}
          </div>
          <footer className="page-footer">Project E-Rupee PoC <span>·</span> Local simulation only <span>·</span> API-backed role controls</footer>
        </div>
      </main>
      </div>
    </div>
  );
}

type LoginChallenge = {
  access_token?: string | null;
  mfa_required?: boolean;
  mfa_token?: string | null;
  email_hint?: string | null;
  delivery_mode?: string | null;
};

function Login({ onSuccess }: { onSuccess: (accessToken: string) => void }) {
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  useAutoDismiss(error, setError);
  const [working, setWorking] = useState(false);
  const [captcha, setCaptcha] = useState<{ id: string; png: string } | null>(null);
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [step, setStep] = useState<"credentials" | "code">("credentials");
  const [mfaToken, setMfaToken] = useState("");
  const [otp, setOtp] = useState("");
  const [emailHint, setEmailHint] = useState("");

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    setCaptcha(null);
    setCaptchaAnswer("");
    try {
      const response = await fetch(`${API}/auth/captcha`, { cache: "no-store" });
      if (!response.ok) throw new Error("The check code could not be loaded. Try again in a moment.");
      const data = await response.json() as { captcha_id: string; image_png: string };
      setCaptcha({ id: data.captcha_id, png: data.image_png });
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCaptcha().catch((reason: Error) => setError(reason.message));
  }, [loadCaptcha]);

  async function readError(response: Response, fallback: string) {
    if (response.status === 429) return "Too many attempts. Wait a minute and try again.";
    const data = await response.json().catch(() => null);
    return typeof data?.detail === "string" ? data.detail : fallback;
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setWorking(true);
    const form = new FormData(event.currentTarget);
    try {
      if (!captcha || captchaLoading) throw new Error("Wait for the check code image, then try again.");
      let response: Response;
      try {
        response = await fetch(`${API}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            username: String(form.get("email")),
            password: String(form.get("password")),
            captcha_id: captcha.id,
            captcha_answer: captchaAnswer,
          }),
        });
      } catch {
        throw new Error(API_UNREACHABLE);
      }
      if (!response.ok) {
        await loadCaptcha().catch(() => {});
        throw new Error(await readError(response, "Email or password is incorrect."));
      }
      const result = await response.json() as LoginChallenge;
      if (result.access_token) {
        onSuccess(result.access_token);
        return;
      }
      if (!result.mfa_token) throw new Error("Sign-in could not continue. Try again.");
      setMfaToken(result.mfa_token);
      setEmailHint(result.email_hint ?? "");
      setOtp("");
      setStep("code");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const code = otp.replace(/\D/g, "");
    if (code.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setWorking(true);
    try {
      let response: Response;
      try {
        response = await fetch(`${API}/auth/mfa`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mfa_token: mfaToken, code }),
        });
      } catch {
        throw new Error(API_UNREACHABLE);
      }
      if (!response.ok) throw new Error(await readError(response, "That code is incorrect."));
      const result = await response.json() as { access_token: string };
      onSuccess(result.access_token);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function resendCode() {
    setError("");
    setWorking(true);
    try {
      let response: Response;
      try {
        response = await fetch(`${API}/auth/mfa/resend`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mfa_token: mfaToken }),
        });
      } catch {
        throw new Error(API_UNREACHABLE);
      }
      if (!response.ok) throw new Error(await readError(response, "Could not resend the code."));
      const result = await response.json() as { email_hint?: string };
      if (result.email_hint) setEmailHint(result.email_hint);
      setOtp("");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setWorking(false);
    }
  }

  function restart() {
    setStep("credentials");
    setMfaToken("");
    setOtp("");
    setEmailHint("");
    setError("");
    loadCaptcha().catch((reason: Error) => setError(reason.message));
  }

  return <main className="login-page">
    <header className="bank-bar">
      <div className="brand bank-brand"><span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>DIGITAL RUPEE</small></span></div>
      <div className="bank-bar-actions">
        <span className="bank-bar-label">Corporate expense control</span>
      </div>
    </header>
    <ThemeToggle />
    <div className="login-layout">
      <section className="login-intro">
        <p className="eyebrow">DIGITAL RUPEE</p>
        <h1>Sign in the way a bank handles a rupee balance</h1>
        <ul className="login-points">
          <li><strong>Rules before the debit</strong><span>A payment settles only when the merchant and amount match the policy on that balance.</span></li>
          <li><strong>A signed record</strong><span>Allocations, payments, and returns are written as ledger entries you can trace.</span></li>
          <li><strong>Two steps</strong><span>Work email and password, then a 6-digit code we send to that same email address.</span></li>
        </ul>
      </section>
      <section className="login-card">
      <p className="eyebrow">SECURE SIGN-IN</p>
      <h1>{step === "credentials" ? "Sign in" : "Email verification"}</h1>
      {step === "code" && <p className="muted">
        {emailHint
          ? `We sent a 6-digit verification code to ${emailHint}. Enter it below to finish signing in.`
          : "Enter the 6-digit verification code sent to your email."}
      </p>}
      {error && <div className="alert error" role="alert">{error}</div>}
      {step === "credentials" ? <form onSubmit={submitCredentials} className="stack-form">
        <label>Email address<input type="email" name="email" autoComplete="username" required placeholder="name@organization.local" /></label>
        <label>Password
          <div className="password-field">
            <input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" required />
            <button type="button" className="quiet-button" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword}>{showPassword ? "Hide" : "Show"}</button>
          </div>
        </label>
        <div className="check-code">
          <span id="captcha-label">Security check</span>
          <div className="captcha-row">
            {captcha ? <img alt="Five-character security code" src={`data:image/png;base64,${captcha.png}`} /> : <span className="captcha-placeholder" aria-live="polite">{captchaLoading ? "Loading code…" : "Code unavailable"}</span>}
            <button type="button" className="quiet-button captcha-refresh" disabled={captchaLoading || working} onClick={() => loadCaptcha().catch((reason: Error) => setError(reason.message))} aria-label="Get a new security code">
              <span aria-hidden="true">↻</span>{captchaLoading ? "Loading" : "New code"}
            </button>
          </div>
          <input aria-labelledby="captcha-label" value={captchaAnswer} onChange={(event) => setCaptchaAnswer(event.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 5))} autoComplete="off" maxLength={5} required spellCheck={false} placeholder="Enter the 5 characters" />
        </div>
        <button className="button primary" type="submit" disabled={working || captchaLoading || !captcha || captchaAnswer.length !== 5}>{working ? "Checking…" : "Continue securely"}</button>
      </form> : <form onSubmit={submitCode} className="stack-form">
        <p className="category-note">We sent a 6-digit code to {emailHint || "your email address"}. It expires in five minutes.</p>
        <label>Email verification code
          <input className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6 digits" required />
        </label>
        <button className="button primary" type="submit" disabled={working}>{working ? "Verifying…" : "Verify and sign in"}</button>
        <button type="button" className="quiet-button" disabled={working} onClick={() => void resendCode()}>Resend code</button>
        <button type="button" className="quiet-button" onClick={restart}>Use a different account</button>
      </form>}
      </section>
    </div>
  </main>;
}

function RoleGuide({ role }: { role: string }) {
  const guide = roleGuides[role];
  const storageKey = `erupeer-guide-${role}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(storageKey) === "hidden");
  if (!guide || hidden) return null;
  return <section className="panel guide-panel" aria-label="How to use this demo">
    <div className="panel-heading"><div><h2>{guide.title}</h2><p>A quick walkthrough for the {roleName[role] ?? role} role.</p></div>
      <button className="quiet-button" onClick={() => { localStorage.setItem(storageKey, "hidden"); setHidden(true); }}>Hide guide</button></div>
    <ol className="guide-steps">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
  </section>;
}

function InteractiveWeekPayments({
  days, onRefresh,
}: {
  days: PlatformWeek[];
  onRefresh: () => void;
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [metric, setMetric] = useState<"count" | "amount">("count");
  const [selected, setSelected] = useState(() => days.find((day) => day.date === todayIso)?.date ?? days[days.length - 1]?.date ?? "");
  const [hover, setHover] = useState<string | null>(null);
  const [livePulse, setLivePulse] = useState(0);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (!days.some((day) => day.date === selected) && days.length) {
      setSelected(days.find((day) => day.date === todayIso)?.date ?? days[days.length - 1].date);
    }
  }, [days, selected, todayIso]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLivePulse((value) => value + 1);
      refreshRef.current();
    }, 12000);
    return () => window.clearInterval(timer);
  }, []);

  const active = days.find((day) => day.date === selected) ?? days[days.length - 1];
  const weekSettled = days.reduce((sum, day) => sum + day.count, 0);
  const weekAmount = days.reduce((sum, day) => sum + Number(day.amount ?? 0), 0);
  const weekRejected = days.reduce((sum, day) => sum + (day.rejected ?? 0), 0);
  const peak = Math.max(
    1,
    ...days.map((day) => (metric === "count" ? day.count + (day.rejected ?? 0) : Number(day.amount ?? 0))),
  );

  // function onKeyDay(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  function onKeyDay(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = event.key === "ArrowRight"
        ? days[(index + 1) % days.length]
        : days[(index - 1 + days.length) % days.length];
      setSelected(next.date);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelected(days[index].date);
    }
  }

  const valueFor = (day: PlatformWeek) => metric === "count" ? day.count : Number(day.amount ?? 0);
  const displayValue = (day: PlatformWeek) => metric === "count" ? String(day.count) : money(day.amount ?? 0);

  return <section className="panel platform-week interactive-week">
    <div className="panel-heading week-heading">
      <div>
        <h2>Payments this week</h2>
        <p>Settled payments for the last seven days. Hover or select a day for details.</p>
      </div>
      <div className="week-toolbar">
        <div className="week-toggle" role="group" aria-label="Chart metric">
          <button type="button" className={metric === "count" ? "active" : ""} onClick={() => setMetric("count")}>Count</button>
          <button type="button" className={metric === "amount" ? "active" : ""} onClick={() => setMetric("amount")}>Amount</button>
        </div>
        <button type="button" className="button secondary small" onClick={onRefresh}>Refresh</button>
      </div>
    </div>

    <div className="week-summary" aria-live="polite">
      <article><span>Week settled</span><strong>{weekSettled}</strong></article>
      <article><span>Week volume</span><strong>{money(weekAmount)}</strong></article>
      <article><span>Rejected</span><strong>{weekRejected}</strong></article>
      <article className="week-live"><span>Live feed</span><strong>#{livePulse}</strong><small>auto-refresh</small></article>
    </div>

    <div
      className="week-chart interactive"
      role="listbox"
      aria-label="Payments this week by day"
      aria-activedescendant={active ? `week-day-${active.date}` : undefined}
    >
      {days.map((day, index) => {
        const value = valueFor(day);
        const height = value <= 0 ? 4 : Math.max(14, Math.round((value / peak) * 100));
        const isSelected = day.date === selected;
        const isHover = day.date === hover;
        return <button
          key={day.date}
          id={`week-day-${day.date}`}
          type="button"
          role="option"
          aria-selected={isSelected}
          className={`week-col week-col-btn ${isSelected ? "selected" : ""} ${isHover ? "hover" : ""} ${day.date === todayIso ? "today" : ""} ${value <= 0 ? "is-empty" : ""}`}
          onMouseEnter={() => setHover(day.date)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(day.date)}
          onBlur={() => setHover(null)}
          onClick={() => setSelected(day.date)}
          onKeyDown={(event) => onKeyDay(event, index)}
        >
          <span className="week-count">{displayValue(day)}</span>
          <span className="week-track" aria-hidden="true">
            <span className={`week-bar ${value <= 0 ? "empty" : ""}`} style={{ height: `${height}%`, transitionDelay: `${index * 40}ms` }} />
            {(day.rejected ?? 0) > 0 && metric === "count" && (
              <span className="week-bar rejected" style={{ height: `${Math.max(8, Math.round(((day.rejected ?? 0) / peak) * 100))}%` }} title={`${day.rejected} rejected`} />
            )}
          </span>
          <span className="week-label">{day.label}</span>
          <span className="week-tooltip">
            <strong>{new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</strong>
            <span>{day.count} settled · {money(day.amount ?? 0)}</span>
            <span>{day.rejected ?? 0} rejected · {day.escrow ?? 0} escrow · {day.exceptions ?? 0} exceptions</span>
          </span>
        </button>;
      })}
    </div>
  </section>;
}

function PlatformOverview({ platform, onRefresh }: {
  platform: PlatformSnapshot;
  onRefresh: () => void;
}) {
  return <div className="dashboard-grid platform-overview">
    <div className="welcome-row">
      <div><h2>Platform overview</h2><p className="muted">All organizations at a glance.</p></div>
    </div>
    <div className="metric-grid">
      <article className="metric-card"><span className="metric-label">Organizations</span><strong>{platform.organization_count}</strong><small>Local organizations on this platform</small></article>
      <article className="metric-card"><span className="metric-label">Payments this month</span><strong>{platform.payments_this_month}</strong><small>Settled payments and escrow releases</small></article>
      <article className="metric-card"><span className="metric-label">Subscription revenue</span><strong className="metric-value-text">Not billed</strong><small>Subscription billing is not enabled</small></article>
      <article className="metric-card"><span className="metric-label">System health</span><strong className={`metric-value-text ${platform.services_up ? "text-good" : "text-bad"}`}>{platform.services_up ? "All services up" : "Check required"}</strong><small>Local API, ledger, and audit chain</small></article>
    </div>
    <div className="platform-split">
      <section className="panel platform-orgs">
        <div className="panel-heading"><div><h2>Organizations</h2><p>Name, people, and status.</p></div></div>
        {platform.organizations.length === 0 ? <p className="empty">No organizations yet.</p> : <div className="table-scroll" role="region" aria-label="Organizations" tabIndex={0}><table className="compact-table"><thead><tr><th>Name</th><th className="num">Users</th><th>Status</th></tr></thead><tbody>
          {platform.organizations.map((org) => <tr key={org.id}><td>{org.name}</td><td className="num">{org.users}</td><td><span className={`status ${org.status}`}>{org.status}</span></td></tr>)}
        </tbody></table></div>}
      </section>
      <InteractiveWeekPayments days={platform.payments_this_week} onRefresh={onRefresh} />
    </div>
  </div>;
}

function Overview({ dashboard, user, tokens, policies, merchants, working, onOpen, onVerify, onRefresh }: {
  dashboard: Dashboard; user: User; tokens: TokenItem[]; policies: PolicyItem[];
  merchants: Merchant[]; working: boolean;
  onOpen: (page: string) => void;
  onVerify: () => void; onRefresh: () => void;
}) {
  const [paymentError, setPaymentError] = useState("");
  const [paymentNotice, setPaymentNotice] = useState("");
  const [isPaying, setIsPaying] = useState(false);
  useAutoDismiss(paymentNotice, setPaymentNotice);
  useAutoDismiss(paymentError, setPaymentError);
  const ownedToken = tokens.find((item) => item.status === "active");
  const activePolicy = policies.find((policy) => policy.name === ownedToken?.policy);
  const allowedMerchantCodes = activePolicy?.config.merchant_ids ?? [];
  const allowedCategories = Object.entries(
    merchants
      .filter((merchant) => activePolicy?.config.allowed_mcc?.includes(merchant.mcc))
      .reduce<Record<string, Set<string>>>((groups, merchant) => {
        (groups[merchantType(merchant.mcc).category] ??= new Set()).add(merchant.mcc);
        return groups;
      }, {}),
  ).map(([category, mccs]) => `${category} (MCC ${[...mccs].join(", ")})`);
  const merchantLabel = (merchant: Merchant) => {
    const base = `${merchant.name} · MCC ${merchant.mcc}`;
    if (!merchant.verified) return `${base} · not verified by Finance`;
    return allowedMerchantCodes.includes(merchant.merchant_code) ? `${base} · allowed by your policy` : `${base} · outside your policy (will be rejected)`;
  };
  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownedToken) return;
    setPaymentError("");
    setPaymentNotice("");
    setIsPaying(true);
    const form = event.currentTarget; // React clears currentTarget after the handler returns; capture before awaiting
    const values = new FormData(form);
    try {
      const response = await api<{ approved: boolean; transaction: Transaction }>("/payments", localStorage.getItem("erupeer-token") ?? "", {
        method: "POST",
        body: JSON.stringify({
          token_uid: ownedToken.token_uid,
          merchant_code: values.get("merchant"),
          amount: values.get("amount"),
          description: values.get("description"),
          idempotency_key: crypto.randomUUID(),
        }),
      });
      setPaymentNotice(response.approved
        ? `Payment of ${money(response.transaction.amount)} approved and settled (transaction #${response.transaction.id}).`
        : `Payment rejected: ${response.transaction?.reason ?? "policy rule"}. You can ask Finance for a one-time exception from the Transactions page.`);
      form.reset();
      onRefresh();
    } catch (reason) { setPaymentError((reason as Error).message); }
    finally { setIsPaying(false); }
  }
  if (user.role === "super_admin") {
    return dashboard.platform
      ? <PlatformOverview platform={dashboard.platform} onRefresh={onRefresh} />
      : <p className="empty">Loading your workspace…</p>;
  }
  const cards = [
    ["Total issued", money(dashboard.total_issued), "Simulated funds issued"],
    ["Total spent", money(dashboard.total_spent), "Settled expense and escrow"],
    ["Available balance", money(dashboard.available_balance), "Remaining active allocations"],
    ["Escrow balance", money(dashboard.escrow_balance), "Funds locked for vendors"],
  ];
  return <div className="dashboard-grid">
    <div className="welcome-row"><div><p className="eyebrow">YOUR CONTROL OVER EVERY RUPEE</p><h2>Good to see you, {user.full_name.split(" ")[0]}</h2><p className="muted">Track allocations and conditional payments across your workspace.</p></div>
      <button className="button secondary" onClick={onRefresh} disabled={working}>Refresh data</button>
    </div>
    <RoleGuide role={user.role} />
    <div className="metric-grid">{cards.map(([label, value, helper]) => <article className="metric-card" key={label}><span className="metric-label">{label}</span><strong>{value}</strong><small>{helper}</small></article>)}</div>
    <div className="metric-grid compact">
      <article className="metric-card"><span className="metric-label">Rejected attempts</span><strong>{dashboard.rejected_attempts}</strong><small>Each attempt has a policy reason</small></article>
      <article className="metric-card"><span className="metric-label">Expired funds returned</span><strong>{money(dashboard.expired_funds)}</strong><small>Recorded as compensating entries</small></article>
      <article className="metric-card"><span className="metric-label">Ledger integrity</span><strong className={dashboard.verification.valid ? "text-good" : "text-bad"}>{dashboard.verification.valid ? "Verified" : "Attention"}</strong><small>{dashboard.verification.checked ?? 0} entries checked</small></article>
    </div>
    {user.role === "employee" && <section className="panel pay-panel">
      <div className="panel-heading"><div><h2>Request a simulated payment</h2><p>{ownedToken ? `Allocation "${ownedToken.policy}" — only the merchant types in your policy are permitted.` : "You have no active allocation."}</p></div>
        <span className="balance-tag">{ownedToken ? `${money(ownedToken.remaining)} available` : "No active allocation"}</span></div>
      {ownedToken && <p className="category-note">Allowed: {allowedCategories.join(", ") || "None"} · Valid until {new Date(ownedToken.valid_until).toLocaleDateString()}</p>}
      {!ownedToken && <p className="empty">Ask your Organization Admin to create an approved expense policy and allocate funds to you. Once allocated, your balance appears here.</p>}
      {paymentError && <div className="alert error" role="alert">{paymentError}</div>}
      {paymentNotice && <div className={`alert ${paymentNotice.startsWith("Payment rejected") ? "error" : "success"}`} role="status">{paymentNotice}</div>}
      {ownedToken && <form className="payment-form" onSubmit={pay}>
        <label>Merchant<select name="merchant" required defaultValue=""><option value="" disabled>Select merchant</option>{merchants.map((merchant) => <option key={merchant.id} value={merchant.merchant_code}>{merchantLabel(merchant)}</option>)}</select></label>
        <label>Amount (₹)<input name="amount" type="number" min="0.01" max={ownedToken.remaining} step="0.01" required placeholder={`Up to ${money(ownedToken.remaining)}`} /></label>
        <label>Purpose<input name="description" maxLength={240} placeholder="e.g. Flight to client site" /></label>
        <button className="button primary" type="submit" disabled={isPaying}>{isPaying ? "Submitting…" : "Submit payment"}</button>
      </form>}
    </section>}
    {user.role === "finance" && <div className="action-strip"><div><strong>Finance operations</strong><span>Close lapsed allocations (returns funds to treasury) and export reconciliation evidence.</span></div>
      <button className="button secondary" onClick={onVerify} disabled={working}>Process expired balances</button><ExportLinks /></div>}
    <section className="panel"><div className="panel-heading"><div><h2>Recent transactions</h2><p>Latest signed, append-only simulation records.</p></div><span className={`verify-pill ${dashboard.verification.valid ? "good" : "bad"}`}>{dashboard.verification.valid ? "Chain valid" : "Chain altered"}</span></div><TransactionTable rows={dashboard.recent_transactions} /></section>
  </div>;
}

const kindLabel: Record<string, string> = {
  issuance: "Allocation issued", payment: "Payment", payment_attempt: "Payment attempt", escrow_release: "Escrow released",
  refund: "Refund", expiry_return: "Expired → treasury", token_expired: "Allocation expired", token_transfer: "Allocation transferred",
  payment_exception_settlement: "Exception settled",
};

function TransactionTable({ rows, onException }: { rows: Transaction[]; onException?: (row: Transaction) => void }) {
  if (!rows.length) return <p className="empty">No transaction records match this view.</p>;
  return <div className="table-scroll" role="region" aria-label="Transaction records; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Transaction</th><th>Type</th><th>Amount</th><th>Account flow</th><th>Status</th><th>Time</th>{onException && <th></th>}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}><td className="mono">#{row.id}</td><td>{kindLabel[row.kind] ?? row.kind.replace(/_/g, " ")}</td><td className="amount">{money(row.amount)}</td>
      <td><span className="account-flow" title={`${row.from_account} → ${row.to_account}`}>{shortAccount(row.from_account)} → {shortAccount(row.to_account)}</span></td><td><span className={`status ${row.status}`}>{row.status}</span></td>
      <td>{row.created_at ? new Date(row.created_at).toLocaleString() : "—"}</td>
      {onException && <td>{row.kind === "payment_attempt" && row.status === "rejected" && <button className="exception-link" onClick={() => onException(row)}>Request review</button>}</td>}
    </tr>)}</tbody></table></div>;
}

type ActionFn = (path: string, body?: object, method?: string, options?: { confirm?: string; success?: string }) => Promise<boolean>;

function InvoicesPanel({ user, invoices, tokens, working, action }: {
  user: User; invoices: Invoice[]; tokens: TokenItem[]; working: boolean; action: ActionFn;
}) {
  const vendorToken = tokens.find((token) => token.status === "active");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vendorToken) return;
    const form = event.currentTarget; const values = new FormData(form);
    if (await action("/invoices", { token_uid: vendorToken.token_uid, invoice_number: values.get("number"), amount: values.get("amount"), milestone: values.get("milestone"), evidence: values.get("evidence") }, "POST", { success: "Invoice submitted. Finance will review the milestone." })) form.reset();
  }
  return <div className="stack-layout">
    {user.role === "vendor" && <section className="panel"><div className="panel-heading"><div><h2>Submit invoice milestone</h2><p>Describe what was delivered; Finance approves the milestone before escrow is released.</p></div>
      <span className="balance-tag">{vendorToken ? `${money(vendorToken.remaining)} in escrow` : "No active escrow"}</span></div>
      {!vendorToken && <p className="empty">No active escrow allocation. Ask the Organization Admin to create a milestone policy and allocate escrow to you.</p>}
      {vendorToken && <form className="payment-form" onSubmit={submit}><label>Invoice number<input name="number" required maxLength={100} placeholder="INV-2026-001" /></label><label>Amount (₹)<input name="amount" type="number" min="0.01" max={vendorToken.remaining} step="0.01" required placeholder={`Up to ${money(vendorToken.remaining)}`} /></label><label>Milestone<input name="milestone" required maxLength={240} placeholder="e.g. Phase 1 delivery" /></label><label>Delivery evidence<textarea name="evidence" required maxLength={4000} rows={3} placeholder="Goods receipt note number, acceptance email, demo link…" /></label><button className="button primary" disabled={working}>Submit invoice</button></form>}
    </section>}
    <section className="panel"><div className="panel-heading"><div><h2>{user.role === "vendor" ? "Your submitted invoices" : "Invoice and escrow queue"}</h2><p>Flow: submitted → approved (milestone verified) → released (paid from escrow). A released invoice can be refunded back.</p></div>{user.role !== "vendor" && <ExportLinks />}</div>
      {invoices.length === 0 ? <p className="empty">No invoices have been submitted yet.</p> : <div className="invoice-list">{invoices.map((invoice) => <article className="invoice-card" key={invoice.id}>
        <div><span className="eyebrow">INVOICE {invoice.invoice_number}</span><h3>{invoice.milestone}</h3><p>{invoice.evidence}</p></div>
        <div className="invoice-side"><strong>{money(invoice.amount)}</strong><span className={`status ${invoice.status}`}>{invoice.status}</span>
          {user.role === "finance" && <div className="invoice-actions">
            {invoice.status === "submitted" && <button className="button secondary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/milestone-approval`, undefined, "POST", { success: `Milestone for invoice ${invoice.invoice_number} approved. You can now release the escrow.` })}>Approve milestone</button>}
            {invoice.status === "approved" && <button className="button primary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/release`, undefined, "POST", {
              confirm: `Release ${money(invoice.amount)} from escrow to the vendor for invoice ${invoice.invoice_number}? This writes a signed ledger entry.`,
              success: `Escrow released for invoice ${invoice.invoice_number}.`,
            })}>Release escrow</button>}
            {invoice.status === "released" && <button className="button secondary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/refund`, undefined, "POST", {
              confirm: `Refund ${money(invoice.amount)} for invoice ${invoice.invoice_number} back to escrow? This is recorded as a compensating transaction.`,
              success: `Invoice ${invoice.invoice_number} refunded.`,
            })}>Refund</button>}
          </div>}
        </div></article>)}</div>}
    </section>
  </div>;
}

function OrganizationPanel({ merchants, employees, policies, tokens, working, action }: {
  merchants: Merchant[];
  employees: Employee[]; policies: PolicyItem[]; tokens: TokenItem[];
  working: boolean; action: ActionFn;
}) {
  const [policyBeneficiaryId, setPolicyBeneficiaryId] = useState("");
  const [allocationOwnerId, setAllocationOwnerId] = useState("");
  const [allocationPolicyId, setAllocationPolicyId] = useState("");
  const selectedBeneficiary = employees.find((employee) => employee.id === Number(policyBeneficiaryId));
  const verifiedMerchants = merchants.filter((merchant) => merchant.verified);
  const groupedMerchants = verifiedMerchants.reduce<Record<string, Merchant[]>>((groups, merchant) => {
    const category = merchantType(merchant.mcc).category;
    (groups[category] ??= []).push(merchant);
    return groups;
  }, {});
  const activePeople = employees.filter((person) => person.is_active);
  const personName = (id?: number) => employees.find((person) => person.id === id)?.full_name ?? "—";
  const allocationPolicies = policies.filter((policy) =>
    policy.status === "active" && policy.config.beneficiary_id === Number(allocationOwnerId)
  );

  const pendingPolicies = policies.filter((policy) => policy.status === "pending");
  async function createEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    if (await action("/employees", { email: values.get("email"), full_name: values.get("name"), password: values.get("password") }, "POST", { success: `Employee ${values.get("email")} created. Share the temporary password with them.` })) form.reset();
  }
  async function createMerchant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    if (await action("/merchants", { merchant_code: values.get("code"), name: values.get("name"), mcc: values.get("mcc") }, "POST", { success: "Merchant added. It can be used in policies once Finance verifies it." })) form.reset();
  }
  async function createVendor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    if (await action("/vendors", { email: values.get("email"), full_name: values.get("name"), password: values.get("password") }, "POST", { success: `Vendor ${values.get("email")} created.` })) form.reset();
  }
  async function createPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const merchantsSelected = values.getAll("merchants").map(String);
    const mccSelected = [...new Set(verifiedMerchants
      .filter((merchant) => merchantsSelected.includes(merchant.merchant_code))
      .map((merchant) => merchant.mcc))];
    if (selectedBeneficiary?.role === "employee" && merchantsSelected.length === 0) {
      window.alert("Select at least one allowed merchant for an employee expense policy.");
      return;
    }
    if (await action("/policies", {
      name: values.get("policy_name"), beneficiary_id: Number(values.get("beneficiary")),
      merchant_ids: merchantsSelected, allowed_mcc: mccSelected, budget: values.get("budget"),
      max_transaction: values.get("max_transaction"),
      valid_from: new Date(`${String(values.get("valid_from"))}T00:00:00`).toISOString(),
      valid_until: new Date(`${String(values.get("valid_until"))}T23:59:59.999`).toISOString(),
      milestone_required: selectedBeneficiary?.role === "vendor",
    }, "POST", { success: "Policy submitted. It becomes active once Finance approves it; then you can allocate funds." })) { form.reset(); setPolicyBeneficiaryId(""); }
  }
  async function allocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const owner = employees.find((employee) => employee.id === Number(values.get("owner")));
    if (await action("/tokens/allocate", {
      owner_id: Number(values.get("owner")), policy_id: Number(values.get("policy")),
      amount: values.get("allocation"),
      valid_until: new Date(`${String(values.get("expiry"))}T23:59:59.999`).toISOString(),
    }, "POST", {
      confirm: `Allocate ${money(String(values.get("allocation")))} of simulated funds to ${owner?.full_name ?? "this beneficiary"}? This issues a token from the treasury and is recorded in the ledger.`,
      success: "Funds allocated. The beneficiary can see the balance on their Overview.",
    })) { form.reset(); setAllocationOwnerId(""); setAllocationPolicyId(""); }
  }
  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const uid = String(values.get("token_uid"));
    const target = employees.find((employee) => employee.id === Number(values.get("new_owner")));
    if (await action(`/tokens/${uid}/transfer`, { new_owner_id: Number(values.get("new_owner")) }, "POST", {
      confirm: `Transfer this allocation to ${target?.full_name ?? "the selected employee"}? The current owner loses access to the remaining balance.`,
      success: "Allocation transferred.",
    })) form.reset();
  }
  return <div className="stack-layout">
    <section className="panel"><h2>People</h2><p className="muted">Turn off access when someone leaves. They cannot sign in, and an open session stops on their next request. Ledger history stays.</p>
      <div className="table-scroll" role="region" aria-label="People in this organization" tabIndex={0}><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Access</th><th></th></tr></thead><tbody>{employees.map((person) => <tr key={person.id}><td>{person.full_name}</td><td>{person.email}</td><td>{roleName[person.role] ?? person.role}</td><td><span className={`status ${person.is_active ? "active" : "inactive"}`}>{person.is_active ? "Active" : "Off"}</span></td><td><button type="button" className="button secondary small" disabled={working} onClick={() => action(`/users/${person.id}/access`, { is_active: !person.is_active }, "PATCH", { confirm: person.is_active ? `Turn off access for ${person.full_name}? They will not be able to sign in.` : `Turn access back on for ${person.full_name}?`, success: person.is_active ? `${person.full_name} can no longer sign in.` : `${person.full_name} can sign in again.` })}>{person.is_active ? "Turn off" : "Turn on"}</button></td></tr>)}</tbody></table></div>
    </section>
    <section className="panel"><h2>Policies</h2><p className="muted">Pending policies need Finance approval before funds can be allocated. Finance can retire an active policy from Approvals.</p>
      {policies.length === 0 ? <p className="empty">No policies yet.</p> : <div className="table-scroll" role="region" aria-label="Spending policies" tabIndex={0}><table><thead><tr><th>Policy</th><th>Beneficiary</th><th>Budget</th><th>Status</th></tr></thead><tbody>{policies.map((policy) => <tr key={policy.id}><td>{policy.name}</td><td>{personName(policy.config.beneficiary_id)}</td><td>{money(policy.config.budget ?? "0")}</td><td><span className={`status ${policy.status}`}>{policy.status}</span></td></tr>)}</tbody></table></div>}
    </section>
    <section className="panel"><h2>Employee access</h2><p className="muted">Provision a new organization-scoped employee account.</p>
      <form className="payment-form" onSubmit={createEmployee}><label>Full name<input name="name" required minLength={2} /></label><label>Email<input type="email" name="email" required /></label><label>Temporary password<input type="password" name="password" required minLength={12} autoComplete="new-password" /></label><button className="button primary" disabled={working}>Add employee</button></form>
    </section>
    <section className="panel"><h2>Vendor onboarding</h2><p className="muted">Provision a vendor identity before creating a milestone escrow policy.</p>
      <form className="payment-form" onSubmit={createVendor}><label>Vendor name<input name="name" required minLength={2} /></label><label>Email<input type="email" name="email" required /></label><label>Temporary password<input type="password" name="password" required minLength={12} autoComplete="new-password" /></label><button className="button secondary" disabled={working}>Add vendor</button></form>
    </section>
    <section className="panel"><h2>Expense policy and budget</h2><p className="muted">A policy is the "smart condition": who may spend, where (merchant types), how much, and until when. New policies wait for Finance approval before funds can be allocated.</p>
      {pendingPolicies.length > 0 && <div className="alert success" role="status">Awaiting Finance approval: {pendingPolicies.map((policy) => policy.name).join(", ")}.</div>}
      <form className="payment-form policy-form" onSubmit={createPolicy}><label>Policy name<input name="policy_name" required placeholder="e.g. Q3 Sales Travel" /></label><label>Beneficiary<select name="beneficiary" required value={policyBeneficiaryId} onChange={(event) => setPolicyBeneficiaryId(event.target.value)}><option value="" disabled>Choose employee or vendor</option>{activePeople.map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name} · {roleName[employee.role] ?? employee.role}</option>)}</select></label><label>Total budget (₹)<input name="budget" type="number" min="0.01" step="0.01" required placeholder="30000" /></label><label>Max per transaction (₹)<input name="max_transaction" type="number" min="0.01" step="0.01" required placeholder="15000" /></label><label>Valid from<input name="valid_from" type="date" required defaultValue={todayInput()} /></label><label>Valid until<input name="valid_until" type="date" required defaultValue={todayInput(30)} /></label>
        {selectedBeneficiary?.role === "employee" ? <fieldset className="merchant-picker"><legend>Allowed merchant types</legend><p className="muted">Choose verified merchants permitted for {selectedBeneficiary.full_name}.</p>
          {Object.entries(groupedMerchants).length === 0 ? <p className="empty">No verified merchants are available. Add merchants below and ask Finance to verify them.</p> : Object.entries(groupedMerchants).map(([category, categoryMerchants]) => <div className="merchant-category" key={category}><strong>{category}</strong>{categoryMerchants.map((merchant) => <label className="merchant-option" key={merchant.id}><input type="checkbox" name="merchants" value={merchant.merchant_code} />{merchant.name} <span>{merchant.merchant_code} · MCC {merchant.mcc} · {merchantType(merchant.mcc).description}</span></label>)}</div>)}
        </fieldset> : selectedBeneficiary?.role === "vendor" ? <p className="muted policy-hint">Vendor policies create a milestone escrow: funds are held until Finance approves the vendor's invoice. No merchant list is needed.</p> : <p className="muted policy-hint">Choose a beneficiary first. For employees you will then pick the allowed merchant types.</p>}
        <button className="button primary" disabled={working}>Submit policy for approval</button></form>
    </section>
    <section className="panel"><h2>Allocate simulated balance</h2><p className="muted">Issue funds from the simulated treasury to a beneficiary under one of their Finance-approved policies.</p>
      <form className="payment-form" onSubmit={allocate}><label>Beneficiary<select name="owner" required value={allocationOwnerId} onChange={(event) => { setAllocationOwnerId(event.target.value); setAllocationPolicyId(""); }}><option value="" disabled>Choose beneficiary</option>{activePeople.map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name} · {roleName[employee.role] ?? employee.role}</option>)}</select></label><label>Active policy<select name="policy" required value={allocationPolicyId} onChange={(event) => setAllocationPolicyId(event.target.value)} disabled={!allocationOwnerId}><option value="" disabled>{!allocationOwnerId ? "Choose a beneficiary first" : allocationPolicies.length === 0 ? "No approved policy for this person yet" : "Choose policy"}</option>{allocationPolicies.map((policy) => <option value={policy.id} key={policy.id}>{policy.name}</option>)}</select></label><label>Amount (₹)<input name="allocation" type="number" min="0.01" step="0.01" required placeholder="10000" /></label><label>Expiry date<input name="expiry" type="date" required defaultValue={todayInput(30)} /></label><button className="button secondary" type="submit" disabled={working}>Allocate funds</button></form>
      {allocationOwnerId && allocationPolicies.length === 0 && <p className="muted policy-hint">This person has no active policy. Create one above and ask Finance to approve it.</p>}
    </section>
    <section className="panel"><h2>Transfer employee allocation</h2><p className="muted">Transfers keep the token balance intact and write a signed ledger entry.</p>
      <form className="payment-form" onSubmit={transfer}><label>Active employee token<select name="token_uid" required defaultValue=""><option value="" disabled>Choose allocation</option>{tokens.filter((token) => token.status === "active" && Number(token.remaining) > 0).map((token) => <option value={token.token_uid} key={token.token_uid}>{token.policy} · {money(token.remaining)} remaining</option>)}</select></label><label>New employee<select name="new_owner" required defaultValue=""><option value="" disabled>Choose employee</option>{activePeople.filter((employee) => employee.role === "employee").map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name}</option>)}</select></label><button className="button secondary" type="submit" disabled={working}>Transfer token</button></form>
    </section>
    <section className="panel"><h2>Merchant directory</h2><p className="muted">Merchants are the "where" of a policy. New merchants require Finance verification before they can be added to a policy or receive payments.</p>
      <div className="table-scroll" role="region" aria-label="Merchant directory; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Merchant</th><th>Code</th><th>MCC</th><th>Merchant type</th><th>Verification</th></tr></thead><tbody>{merchants.map((merchant) => <tr key={merchant.id}><td>{merchant.name}</td><td>{merchant.merchant_code}</td><td>{merchant.mcc}</td><td>{merchantType(merchant.mcc).description}</td><td>{merchant.verified ? "Verified" : "Awaiting Finance"}</td></tr>)}</tbody></table></div>
      <form className="payment-form merchant-form" onSubmit={createMerchant}><label>Merchant code<input name="code" required /></label><label>Merchant name<input name="name" required /></label><label>Merchant type (MCC)<input name="mcc" list="merchant-mcc-options" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="Choose a type or enter a 4-digit MCC" required /><datalist id="merchant-mcc-options">{merchantTypes.map((type) => <option value={type.mcc} label={type.description} key={type.mcc} />)}</datalist></label><button className="button secondary" disabled={working}>Add merchant</button></form>
    </section>
  </div>;
}

function PlatformPanel({ section, organizations, working, action, token }: {
  section: "organization" | "subscriptions";
  organizations: Organization[]; working: boolean;
  action: ActionFn; token: string;
}) {
  const [admins, setAdmins] = useState<OrgAdminRow[]>([]);
  const loadAdmins = useCallback(() => {
    api<OrgAdminRow[]>("/organization-admins", token)
      .then(setAdmins)
      .catch(() => setAdmins([]));
  }, [token]);
  useEffect(() => { if (section === "organization") loadAdmins(); }, [section, loadAdmins]);

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    if (await action("/organizations", {
      name: values.get("name"),
      cin_number: values.get("cin_number"),
      gst_number: values.get("gst_number"),
    }, "POST", { success: `Organization "${values.get("name")}" added. Add its admin below.` })) form.reset();
  }
  async function addAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const orgId = String(values.get("organization"));
    if (await action(`/organizations/${orgId}/admin`, { email: values.get("email"), full_name: values.get("name"), password: values.get("password") }, "POST", { success: `Admin ${values.get("email")} created. They can sign in with the temporary password.` })) {
      form.reset();
      loadAdmins();
    }
  }
  async function resetAdminPassword(admin: OrgAdminRow) {
    const next = window.prompt(`Enter a new temporary password for ${admin.full_name} (at least 12 characters):`);
    if (next === null) return;
    const password = next.trim();
    if (password.length < 12) {
      window.alert("Password must be at least 12 characters.");
      return;
    }
    if (await action(`/users/${admin.id}/password`, { password }, "POST", {
      confirm: `Reset password for ${admin.full_name} (${admin.email})? Share the temporary password with them.`,
      success: `Password reset for ${admin.email}. Share the temporary password with them.`,
    })) loadAdmins();
  }
  async function saveSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const orgId = String(values.get("organization"));
    const org = organizations.find((item) => String(item.id) === orgId);
    await action(`/organizations/${orgId}/subscription`, { plan: values.get("plan"), status: values.get("status") }, "PATCH", {
      confirm: values.get("status") === "suspended" ? `Suspend "${org?.name ?? "this organization"}"? All of its users will be locked out until it is reactivated.` : undefined,
      success: "Subscription updated.",
    });
  }
  const organizationTable = <div className="table-scroll organization-table" role="region" aria-label="Organizations; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Organization</th><th>CIN number</th><th>GST number</th><th>Status</th></tr></thead><tbody>{organizations.map((org) => <tr key={org.id}><td>{org.name}</td><td className="mono">{org.cin_number || "—"}</td><td className="mono">{org.gst_number || "—"}</td><td><span className={`status ${org.status}`}>{org.status}</span></td></tr>)}</tbody></table></div>;
  if (section === "organization") {
    return <div className="stack-layout">
      <section className="panel"><h2>Organization</h2><p className="muted">Add a local organization with CIN and GST numbers. Subscription billing is not enabled.</p>
        <form className="payment-form" onSubmit={createOrganization}>
          <label>Organization name<input name="name" required minLength={2} /></label>
          <label>CIN number<input name="cin_number" required minLength={5} maxLength={32} placeholder="e.g. L12345MH2020PLC123456" autoComplete="off" /></label>
          <label>GST number<input name="gst_number" required minLength={5} maxLength={20} placeholder="e.g. 22AAAAA0000A1Z5" autoComplete="off" /></label>
          <button className="button primary" disabled={working}>Add organization</button>
        </form>
        {organizations.length === 0 ? <p className="empty">No organizations yet.</p> : organizationTable}
      </section>
      <section className="panel"><h2>Organization admin</h2><p className="muted">Create the person who will manage one organization. They sign in with the temporary password, then confirm a one-time code sent to their email. Use Reset password after the temporary password to issue a new one.</p>
        {organizations.length === 0 ? <p className="empty">Add an organization first.</p> : <form className="payment-form" onSubmit={addAdmin}><label>Organization<select name="organization" required>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label><label>Admin name<input name="name" required /></label><label>Admin email<input name="email" type="email" required /></label><label>Temporary password<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label><button className="button primary" disabled={working}>Create admin</button></form>}
        {admins.length > 0 && <div className="table-scroll" role="region" aria-label="Organization admins" tabIndex={0}><table><thead><tr><th>Name</th><th>Organization</th><th>Email</th><th>Temporary password</th><th>Reset password</th></tr></thead><tbody>{admins.map((admin) => <tr key={admin.id}><td>{admin.full_name}</td><td>{admin.organization_name || "—"}</td><td>{admin.email}</td><td className="mono">{admin.password ?? "Changed by user"}</td><td><button type="button" className="button secondary small" disabled={working} onClick={() => void resetAdminPassword(admin)}>Reset password</button></td></tr>)}</tbody></table></div>}
      </section>
    </div>;
  }
  if (section === "subscriptions") {
    return <section className="panel"><h2>Subscriptions</h2><p className="muted">Change the plan label or suspend an organization. Suspending locks every user in that organization out until it is active again.</p>
      {organizations.length === 0 ? <p className="empty">Add an organization first.</p> : <>
        {organizationTable}
        <form className="payment-form subscription-form" onSubmit={saveSubscription}><label>Organization<select name="organization" required>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label><label>Plan label<input name="plan" defaultValue="PoC" required /></label><label>Status<select name="status"><option value="active">Active</option><option value="suspended">Suspended</option></select></label><button className="button primary" disabled={working}>Update subscription</button></form>
      </>}
    </section>;
  }
  return null;
}

function PasswordPanel({ working, action, onClose }: { working: boolean; action: ActionFn; onClose: () => void }) {
  const [show, setShow] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const next = String(values.get("next") ?? "");
    const current = String(values.get("current") ?? "");
    const confirmation = String(values.get("confirm") ?? "");
    if (next !== confirmation) {
      window.alert("The new password and the confirmation do not match.");
      return;
    }
    if (await action("/auth/change-password", { current_password: current, new_password: next }, "POST", { success: "Password updated. Use it the next time you sign in." })) {
      form.reset();
      onClose();
    }
  }
  return <section className="panel settle-in"><div className="panel-heading"><div><h2>Change password</h2><p>At least 12 characters. This changes only your own sign-in.</p></div><button className="quiet-button" type="button" onClick={onClose}>Close</button></div>
    <form className="payment-form" onSubmit={submit}><label>Current password<input type={show ? "text" : "password"} name="current" required autoComplete="current-password" /></label><label>New password<input type={show ? "text" : "password"} name="next" required minLength={12} autoComplete="new-password" /></label><label>Confirm new password<input type={show ? "text" : "password"} name="confirm" required minLength={12} autoComplete="new-password" /></label><div className="invoice-actions"><button className="button primary" disabled={working}>Update password</button><button className="button secondary" type="button" onClick={() => setShow((value) => !value)}>{show ? "Hide" : "Show"}</button></div></form>
  </section>;
}

function AuditPanel({ rows, platform = false }: { rows: AuditItem[]; platform?: boolean }) {
  return <section className="panel"><div className="panel-heading"><div><h2>Audit log</h2><p>{platform ? "Every organization, plus platform changes. Entries are only added; nothing here can be edited or deleted." : "Who did what. Entries are only added; nothing here can be edited or deleted."}</p></div></div>
    {rows.length === 0 ? <p className="empty">{platform ? "No audit events yet. Creating organizations, admins, and subscription changes records them here." : "No audit events yet. Creating people, policies, payments and approvals records them here."}</p> : <div className="table-scroll" role="region" aria-label="Audit log" tabIndex={0}><table><thead><tr><th>When</th><th>Who</th>{platform && <th>Organization</th>}<th>Action</th><th>Record</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.created_at ? new Date(row.created_at).toLocaleString() : "—"}</td><td>{row.actor_name}</td>{platform && <td>{row.organization_name ?? "Platform"}</td>}<td>{row.action.split(".").join(" · ")}</td><td className="mono">{row.object_type} {row.object_id}</td></tr>)}</tbody></table></div>}
  </section>;
}

function ExportLinks() {
  const token = localStorage.getItem("erupeer-token");
  const [error, setError] = useState("");
  useAutoDismiss(error, setError);
  async function download(path: string, name: string) {
    setError("");
    try {
      const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("Could not download reconciliation export.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
    } catch (reason) { setError((reason as Error).message); }
  }
  return <div><div className="export-buttons"><button className="button secondary small" onClick={() => void download("/reconciliation.csv", "erupeer-reconciliation.csv")}>Export CSV</button>
    <button className="button secondary small" onClick={() => void download("/reconciliation.pdf", "erupeer-reconciliation.pdf")}>Export PDF</button></div>
    {error && <span role="alert" className="export-error">{error}</span>}</div>;
}
