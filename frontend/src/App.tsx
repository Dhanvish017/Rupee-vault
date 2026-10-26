import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:8000/api";
type User = { id: number; email: string; full_name: string; role: string; organization_id: number | null };
type Transaction = {
  id: number; kind: string; amount: string; from_account: string; to_account: string;
  status: string; reason: string | null; created_at: string; record_hash: string;
};
type PolicyItem = { id: number; name: string; status: string; config: { beneficiary_id?: number; allowed_mcc?: string[]; merchant_ids?: string[]; milestone_required?: boolean } };
type Merchant = { id: number; merchant_code: string; name: string; mcc: string; verified: boolean };
type MerchantType = { mcc: string; category: string; description: string };
type Employee = { id: number; email: string; full_name: string; role: string };
type Organization = { id: number; name: string; status: string; plan: string };
type PlatformSettings = { treasury_balance?: { value: string }; treasury_label?: { value: string } };
type ExceptionItem = {
  id: number; transaction_id: number; requester_id: number; justification: string;
  decision_reason: string | null; status: string; transaction: Transaction;
};
type TokenItem = { token_uid: string; owner_id: number; policy: string; remaining: string; status: string; valid_until: string };
type Invoice = {
  id: number; invoice_number: string; amount: string; milestone: string; evidence: string;
  status: string; milestone_approved: boolean;
};
type Dashboard = {
  total_issued: string; total_spent: string; available_balance: string; rejected_attempts: number;
  expired_funds: string; escrow_balance: string; verification: { valid: boolean; checked?: number };
  recent_transactions: Transaction[];
};

async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const detail = data?.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status}).`);
  }
  return response.json() as Promise<T>;
}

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
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({});
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({ search: "", status: "", start_date: "", end_date: "" });
  const [working, setWorking] = useState(false);

  const load = useCallback(async (currentToken: string, currentUser: User) => {
    const orgContext = currentUser.role !== "super_admin";
    const params = new URLSearchParams({ offset: String(page * 10), limit: "10" });
    if (appliedFilters.search) params.set("search", appliedFilters.search);
    if (appliedFilters.status) params.set("status", appliedFilters.status);
    if (appliedFilters.start_date) params.set("start_date", appliedFilters.start_date);
    if (appliedFilters.end_date) params.set("end_date", appliedFilters.end_date);
    const [stats, ledger, tokenList, merchantList, invoiceList, policyList, employeeList, exceptionList, organizationList, currentPlatformSettings] = await Promise.all([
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
      currentUser.role === "super_admin"
        ? api<PlatformSettings>("/platform/settings", currentToken) : Promise.resolve({} as PlatformSettings),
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
    setPlatformSettings(currentPlatformSettings);
    setUser(currentUser);
  }, [page, appliedFilters]);

  useEffect(() => {
    if (!token) return;
    api<User>("/auth/me", token)
      .then((currentUser) => load(token, currentUser))
      .catch((reason: Error) => {
        setError(reason.message);
        localStorage.removeItem("erupeer-token");
        setToken("");
      });
  }, [token, load]);

  const refresh = async () => {
    if (!token || !user) return;
    setError("");
    try { await load(token, user); } catch (reason) { setError((reason as Error).message); }
  };

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ username: String(form.get("email")), password: String(form.get("password")) }),
      });
      if (!response.ok) throw new Error("Email or password is incorrect.");
      const result = await response.json() as { access_token: string };
      localStorage.setItem("erupeer-token", result.access_token);
      setActive("Overview");
      setMobileNavOpen(false);
      setToken(result.access_token);
    } catch (reason) { setError((reason as Error).message); }
  }

  function logout() {
    localStorage.removeItem("erupeer-token");
    setToken("");
    setUser(null);
    setDashboard(null);
    setActive("Overview");
    setMobileNavOpen(false);
  }

  async function action(path: string, body?: object, method = "POST"): Promise<boolean> {
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await api(path, token, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setNotice("Action completed successfully.");
      if (user) await load(token, user);
      return true;
    } catch (reason) { setError((reason as Error).message); }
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

  if (!token || !user) {
    return <Login onSubmit={login} error={error} />;
  }

  const navigation = ["Overview", "Transactions", ...(user.role === "finance" || user.role === "org_admin" || user.role === "vendor" ? ["Invoices & escrow"] : []),
    ...(user.role === "org_admin" ? ["Organization"] : []), ...(user.role === "super_admin" ? ["Platform"] : [])];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "mobile-nav-open" : ""}`}>
        <div className="sidebar-header">
          <a className="brand" href="#" aria-label="Project E-Rupee home">
            <span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>CONTROL CENTER</small></span>
          </a>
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
        <p className="nav-caption">WORKSPACE</p>
        <nav id="primary-navigation" aria-label="Main navigation">
          {navigation.map((item) => <button key={item} className={`nav-item ${active === item ? "selected" : ""}`} aria-current={active === item ? "page" : undefined} onClick={() => { setActive(item); setMobileNavOpen(false); }}>
            <span className="nav-dot" aria-hidden="true" />{item}
          </button>)}
        </nav>
        <div className="sidebar-foot">
          <span className="simulation-badge"><span /> SIMULATION</span>
          <p>This is a local PoC. No real money or RBI network is connected.</p>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div><span className="eyebrow">NORTHSTAR DEMO ORGANIZATION</span><h1>{active}</h1></div>
          <div className="profile">
            <div className="avatar" aria-hidden="true">{user.full_name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div>
            <div className="profile-copy"><strong>{user.full_name}</strong><small>{roleName[user.role] ?? user.role}</small></div>
            <button className="quiet-button" onClick={logout}>Sign out</button>
          </div>
        </header>
        <div className="content">
          <div className="simulation-banner"><strong>LOCAL SIMULATION</strong><span>Programmable controls, signed records, and balances are simulated for demonstration only.</span></div>
          {error && <div className="alert error" role="alert">{error}</div>}
          {notice && <div className="alert success" role="status">{notice}</div>}
          {active === "Overview" && dashboard && <Overview dashboard={dashboard} user={user} tokens={tokens} policies={policies} merchants={merchants} onVerify={() => action("/expiry/process")} onRefresh={refresh} />}
          {active === "Transactions" && <section className="panel">
            <div className="panel-heading"><div><h2>Transaction history</h2><p>Search and filter signed ledger activity.</p></div>
              <div className={`verify-pill ${dashboard?.verification.valid ? "good" : "bad"}`}>{dashboard?.verification.valid ? "Ledger verified" : "Verification issue"}</div>
            </div>
            <form className="filters" onSubmit={filterTransactions}>
              <label>Search<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Merchant, account, reason" /></label>
              <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="settled">Settled</option><option value="rejected">Rejected</option></select></label>
              <label>From<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
              <label>To<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
              <button className="button secondary" type="submit">Apply filters</button>
            </form>
            <TransactionTable rows={transactions} onException={user.role === "employee" ? (row) => action("/exceptions", { transaction_id: row.id, justification: "Please review this rejected merchant payment for a one-time exception." }) : undefined} />
            <div className="pagination"><span>{transactionTotal} records</span><div>
              <button className="button secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button>
              <span> Page {page + 1} </span>
              <button className="button secondary" disabled={(page + 1) * 10 >= transactionTotal} onClick={() => setPage((value) => value + 1)}>Next</button>
            </div></div>
          </section>}
          {user.role === "finance" && <section className="panel"><div className="panel-heading"><div><h2>Merchant verification</h2><p>Unverified merchants cannot receive policy-authorized payments.</p></div></div>
            {merchants.filter((merchant) => !merchant.verified).length === 0 ? <p className="empty">All registered merchants are verified.</p> :
              merchants.filter((merchant) => !merchant.verified).map((merchant) => <article className="exception-card" key={merchant.id}><div><strong>{merchant.name}</strong><span>{merchant.merchant_code} · MCC {merchant.mcc}</span></div><button className="button secondary" disabled={working} onClick={() => action(`/merchants/${merchant.id}/verify`, undefined, "PATCH")}>Verify merchant</button></article>)}
          </section>}
          {user.role === "finance" && <section className="panel"><div className="panel-heading"><div><h2>Policy approval queue</h2><p>Organization Admin policies remain inactive until Finance approves them.</p></div></div>
            {policies.filter((policy) => policy.status === "pending").length === 0
              ? <p className="empty">No policies are waiting for approval.</p>
              : policies.filter((policy) => policy.status === "pending").map((policy) => <article className="exception-card" key={policy.id}><div><strong>{policy.name}</strong><span>Pending activation</span></div><button className="button primary" disabled={working} onClick={() => action(`/policies/${policy.id}/approval`)}>Approve policy</button></article>)}
          </section>}
          {user.role === "finance" && <section className="panel"><div className="panel-heading"><div><h2>Payment exception requests</h2><p>Approvals still enforce identity, token, validity, budget, limit, and verified merchant checks.</p></div></div>
            {exceptions.length === 0 ? <p className="empty">No exception requests are awaiting review.</p> : exceptions.map((item) => <article className="exception-card" key={item.id}>
              <div><strong>Rejected attempt #{item.transaction_id} · {money(item.transaction.amount)}</strong><span>{item.transaction.reason} · {item.justification}</span><small className={`status ${item.status}`}>{item.status}</small></div>
              {item.status === "pending" && <div className="invoice-actions"><button className="button primary" disabled={working} onClick={() => action(`/exceptions/${item.id}/decision`, { approved: true, reason: "Reviewed by Finance; current controls were revalidated." })}>Approve</button><button className="button secondary" disabled={working} onClick={() => action(`/exceptions/${item.id}/decision`, { approved: false, reason: "Declined after Finance review." })}>Decline</button></div>}
            </article>)}
          </section>}
          {active === "Invoices & escrow" && <InvoicesPanel user={user} invoices={invoices} exceptions={exceptions} policies={policies} merchants={merchants} tokens={tokens} working={working} action={action} />}
          {active === "Organization" && <OrganizationPanel merchants={merchants} employees={employees} policies={policies} tokens={tokens} working={working} action={action} />}
          {active === "Platform" && <PlatformPanel organizations={organizations} settings={platformSettings} working={working} action={action} />}
          <footer className="page-footer">Project E-Rupee PoC <span>·</span> Local simulation only <span>·</span> API-backed role controls</footer>
        </div>
      </main>
    </div>
  );
}

function Login({ onSubmit, error }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; error: string }) {
  return <main className="login-page">
    <section className="login-card">
      <div className="brand login-brand"><span className="brand-mark">₹</span><span><strong>E-Rupee</strong><small>CONTROL CENTER</small></span></div>
      <p className="eyebrow">CORPORATE EXPENSE CONTROL</p><h1>Sign in to your workspace</h1>
      <p className="muted">Use one of the seeded demo accounts and the local DEMO_PASSWORD.</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <form onSubmit={onSubmit} className="stack-form">
        <label>Email address<input type="email" name="email" autoComplete="username" required placeholder="name@organization.local" /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button className="button primary" type="submit">Sign in securely</button>
      </form>
      <div className="login-note"><span>ⓘ</span> Local PoC only — not a real CBDC network or banking service.</div>
    </section>
  </main>;
}

function Overview({ dashboard, user, tokens, policies, merchants, onVerify, onRefresh }: {
  dashboard: Dashboard; user: User; tokens: TokenItem[]; policies: PolicyItem[];
  merchants: Merchant[];
  onVerify: () => void; onRefresh: () => void;
}) {
  const [paymentError, setPaymentError] = useState("");
  const [paymentNotice, setPaymentNotice] = useState("");
  const [isPaying, setIsPaying] = useState(false);
  const ownedToken = tokens.find((item) => item.status === "active");
  const activePolicy = policies.find((policy) => policy.name === ownedToken?.policy);
  const allowedCategories = merchants
    .filter((merchant) => activePolicy?.config.allowed_mcc?.includes(merchant.mcc))
    .map((merchant) => merchant.mcc)
    .filter((mcc, index, all) => all.indexOf(mcc) === index);
  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownedToken) return;
    setPaymentError("");
    setPaymentNotice("");
    setIsPaying(true);
    const values = new FormData(event.currentTarget);
    try {
      const response = await api<{ approved: boolean; transaction: Transaction }>("/payments", localStorage.getItem("erupeer-token") ?? "", {
        method: "POST",
        body: JSON.stringify({ token_uid: ownedToken.token_uid, merchant_code: values.get("merchant"), amount: values.get("amount"), description: values.get("description") }),
      });
      setPaymentNotice(response.approved ? "Payment request approved and recorded." : `Payment rejected: ${response.transaction.reason}`);
      event.currentTarget.reset();
      onRefresh();
    } catch (reason) { setPaymentError((reason as Error).message); }
    finally { setIsPaying(false); }
  }
  const cards = [
    ["Total issued", money(dashboard.total_issued), "Simulated funds issued"],
    ["Total spent", money(dashboard.total_spent), "Settled expense and escrow"],
    ["Available balance", money(dashboard.available_balance), "Remaining active allocations"],
    ["Escrow balance", money(dashboard.escrow_balance), "Funds locked for vendors"],
  ];
  return <div className="dashboard-grid">
    <div className="welcome-row"><div><p className="eyebrow">YOUR CONTROL OVER EVERY RUPEE</p><h2>Good to see you, {user.full_name.split(" ")[0]}</h2><p className="muted">Track allocations and conditional payments across your workspace.</p></div>
      <button className="button secondary" onClick={onRefresh}>Refresh data</button>
    </div>
    <div className="metric-grid">{cards.map(([label, value, helper]) => <article className="metric-card" key={label}><span className="metric-label">{label}</span><strong>{value}</strong><small>{helper}</small></article>)}</div>
    <div className="metric-grid compact">
      <article className="metric-card"><span className="metric-label">Rejected attempts</span><strong>{dashboard.rejected_attempts}</strong><small>Each attempt has a policy reason</small></article>
      <article className="metric-card"><span className="metric-label">Expired funds returned</span><strong>{money(dashboard.expired_funds)}</strong><small>Recorded as compensating entries</small></article>
      <article className="metric-card"><span className="metric-label">Ledger integrity</span><strong className={dashboard.verification.valid ? "text-good" : "text-bad"}>{dashboard.verification.valid ? "Verified" : "Attention"}</strong><small>{dashboard.verification.checked ?? 0} entries checked</small></article>
    </div>
    {user.role === "employee" && <section className="panel pay-panel">
      <div className="panel-heading"><div><h2>Request a simulated payment</h2><p>Only approved travel merchant categories are permitted.</p></div>
        <span className="balance-tag">{ownedToken ? money(ownedToken.remaining) : "No active allocation"}</span></div>
      {ownedToken && <p className="category-note">Authorized MCC categories: {allowedCategories.join(", ") || "None"} · Valid through {new Date(ownedToken.valid_until).toLocaleDateString()}</p>}
      {paymentError && <div className="alert error" role="alert">{paymentError}</div>}
      {paymentNotice && <div className={`alert ${paymentNotice.startsWith("Payment rejected") ? "error" : "success"}`} role="status">{paymentNotice}</div>}
      <form className="payment-form" onSubmit={pay}>
        <label>Merchant<select name="merchant" required defaultValue=""><option value="" disabled>Select merchant</option>{merchants.map((merchant) => <option key={merchant.id} value={merchant.merchant_code}>{merchant.name} · MCC {merchant.mcc}{merchant.verified ? "" : " · Unverified"}</option>)}</select></label>
        <label>Amount (₹)<input name="amount" type="number" min="0.01" max={ownedToken?.remaining ?? "0"} step="0.01" required /></label>
        <label>Purpose<input name="description" maxLength={240} placeholder="Business travel" /></label>
        <button className="button primary" type="submit" disabled={!ownedToken || isPaying}>{isPaying ? "Submitting…" : "Submit request"}</button>
      </form>
    </section>}
    {user.role === "finance" && <div className="action-strip"><div><strong>Finance operations</strong><span>Process approved token expiry and export reconciliation evidence.</span></div>
      <button className="button secondary" onClick={onVerify}>Process expired balances</button><ExportLinks /></div>}
    <section className="panel"><div className="panel-heading"><div><h2>Recent transactions</h2><p>Latest signed, append-only simulation records.</p></div><span className={`verify-pill ${dashboard.verification.valid ? "good" : "bad"}`}>{dashboard.verification.valid ? "Chain valid" : "Chain altered"}</span></div><TransactionTable rows={dashboard.recent_transactions} /></section>
  </div>;
}

function TransactionTable({ rows, onException }: { rows: Transaction[]; onException?: (row: Transaction) => void }) {
  if (!rows.length) return <p className="empty">No transaction records match this view.</p>;
  return <div className="table-scroll" role="region" aria-label="Transaction records; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Transaction</th><th>Type</th><th>Amount</th><th>Account flow</th><th>Status</th><th>Time</th><th>Details</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}><td className="mono">#{row.id}</td><td>{row.kind.replace(/_/g, " ")}</td><td className="amount">{money(row.amount)}</td>
      <td><span className="account-flow">{row.from_account} → {row.to_account}</span></td><td><span className={`status ${row.status}`}>{row.status}</span></td>
      <td>{row.created_at ? new Date(row.created_at).toLocaleString() : "—"}</td>      <td>{row.reason ?? <span className="mono muted">{row.record_hash.slice(0, 10)}…</span>}{onException && row.kind === "payment_attempt" && row.status === "rejected" && <button className="exception-link" onClick={() => onException(row)}>Request review</button>}</td></tr>)}</tbody></table></div>;
}

function InvoicesPanel({ user, invoices, exceptions, policies, merchants, tokens, working, action }: {
  user: User; invoices: Invoice[]; exceptions: ExceptionItem[]; policies: PolicyItem[];
  merchants: { id: number; merchant_code: string; name: string; mcc: string; verified: boolean }[];
  tokens: TokenItem[]; working: boolean; action: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  const [formError, setFormError] = useState("");
  const vendorToken = tokens.find((token) => token.status === "active");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vendorToken) return;
    const values = new FormData(event.currentTarget);
    try {
      if (await action("/invoices", { token_uid: vendorToken.token_uid, invoice_number: values.get("number"), amount: values.get("amount"), milestone: values.get("milestone"), evidence: values.get("evidence") })) event.currentTarget.reset();
    } catch (error) { setFormError((error as Error).message); }
  }
  return <div className="stack-layout">
    {user.role === "vendor" && <section className="panel"><div className="panel-heading"><div><h2>Submit invoice milestone</h2><p>Attach descriptive delivery evidence for Finance review.</p></div></div>
      {formError && <div role="alert" className="alert error">{formError}</div>}
      <form className="payment-form" onSubmit={submit}><label>Invoice number<input name="number" required maxLength={100} /></label><label>Amount (₹)<input name="amount" type="number" min="0.01" max={vendorToken?.remaining ?? "0"} step="0.01" required /></label><label>Milestone<input name="milestone" required maxLength={240} /></label><label>Delivery evidence<textarea name="evidence" required maxLength={4000} rows={3} /></label><button className="button primary" disabled={!vendorToken || working}>Submit invoice</button></form>
    </section>}
    <section className="panel"><div className="panel-heading"><div><h2>{user.role === "vendor" ? "Your submitted invoices" : "Invoice and escrow queue"}</h2><p>Milestone approval is required before an escrow release.</p></div><ExportLinks /></div>
      {invoices.length === 0 ? <p className="empty">No invoices have been submitted.</p> : <div className="invoice-list">{invoices.map((invoice) => <article className="invoice-card" key={invoice.id}>
        <div><span className="eyebrow">INVOICE {invoice.invoice_number}</span><h3>{invoice.milestone}</h3><p>{invoice.evidence}</p></div>
        <div className="invoice-side"><strong>{money(invoice.amount)}</strong><span className={`status ${invoice.status}`}>{invoice.status}</span>
          {user.role === "finance" && <div className="invoice-actions">
            {invoice.status === "submitted" && <button className="button secondary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/milestone-approval`)}>Approve milestone</button>}
            {invoice.status === "approved" && <button className="button primary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/release`)}>Release escrow</button>}
            {invoice.status === "released" && <button className="button secondary" disabled={working} onClick={() => action(`/invoices/${invoice.id}/refund`)}>Refund</button>}
          </div>}
        </div></article>)}</div>}
    </section>
  </div>;
}

function OrganizationPanel({ merchants, employees, policies, tokens, working, action }: {
  merchants: Merchant[];
  employees: Employee[]; policies: PolicyItem[]; tokens: TokenItem[];
  working: boolean; action: (path: string, body?: object, method?: string) => Promise<boolean>;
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
  const allocationPolicies = policies.filter((policy) =>
    policy.status === "active" && policy.config.beneficiary_id === Number(allocationOwnerId)
  );

  async function createEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    if (await action("/employees", { email: values.get("email"), full_name: values.get("name"), password: values.get("password") })) event.currentTarget.reset();
  }
  async function createMerchant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    if (await action("/merchants", { merchant_code: values.get("code"), name: values.get("name"), mcc: values.get("mcc") })) event.currentTarget.reset();
  }
  async function createVendor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    if (await action("/vendors", { email: values.get("email"), full_name: values.get("name"), password: values.get("password") })) event.currentTarget.reset();
  }
  async function createPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const merchantsSelected = values.getAll("merchants").map(String);
    const mccSelected = [...new Set(verifiedMerchants
      .filter((merchant) => merchantsSelected.includes(merchant.merchant_code))
      .map((merchant) => merchant.mcc))];
    if (await action("/policies", {
      name: values.get("policy_name"), beneficiary_id: Number(values.get("beneficiary")),
      merchant_ids: merchantsSelected, allowed_mcc: mccSelected, budget: values.get("budget"),
      max_transaction: values.get("max_transaction"),
      valid_from: new Date(`${String(values.get("valid_from"))}T00:00:00`).toISOString(),
      valid_until: new Date(`${String(values.get("valid_until"))}T23:59:59.999`).toISOString(),
      milestone_required: selectedBeneficiary?.role === "vendor",
    })) event.currentTarget.reset();
  }
  async function allocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    if (await action("/tokens/allocate", {
      owner_id: Number(values.get("owner")), policy_id: Number(values.get("policy")),
      amount: values.get("allocation"),
      valid_until: new Date(`${String(values.get("expiry"))}T23:59:59.999`).toISOString(),
    })) event.currentTarget.reset();
  }
  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const uid = String(values.get("token_uid"));
    if (await action(`/tokens/${uid}/transfer`, { new_owner_id: Number(values.get("new_owner")) })) event.currentTarget.reset();
  }
  return <div className="stack-layout">
    <section className="panel"><h2>Employee access</h2><p className="muted">Provision a new organization-scoped employee account.</p>
      <form className="payment-form" onSubmit={createEmployee}><label>Full name<input name="name" required minLength={2} /></label><label>Email<input type="email" name="email" required /></label><label>Temporary password<input type="password" name="password" required minLength={12} autoComplete="new-password" /></label><button className="button primary" disabled={working}>Add employee</button></form>
    </section>
    <section className="panel"><h2>Vendor onboarding</h2><p className="muted">Provision a vendor identity before creating a milestone escrow policy.</p>
      <form className="payment-form" onSubmit={createVendor}><label>Vendor name<input name="name" required minLength={2} /></label><label>Email<input type="email" name="email" required /></label><label>Temporary password<input type="password" name="password" required minLength={12} autoComplete="new-password" /></label><button className="button secondary" disabled={working}>Add vendor</button></form>
    </section>
    <section className="panel"><h2>Expense policy and budget</h2><p className="muted">Created policies require Finance approval before funds can be allocated.</p>
      <form className="payment-form policy-form" onSubmit={createPolicy}><label>Policy name<input name="policy_name" required /></label><label>Beneficiary<select name="beneficiary" required value={policyBeneficiaryId} onChange={(event) => setPolicyBeneficiaryId(event.target.value)}><option value="" disabled>Choose employee or vendor</option>{employees.map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name} · {employee.role}</option>)}</select></label><label>Budget (₹)<input name="budget" type="number" min="0.01" step="0.01" required /></label><label>Max transaction (₹)<input name="max_transaction" type="number" min="0.01" step="0.01" required /></label><label>Valid from<input name="valid_from" type="date" required /></label><label>Valid until<input name="valid_until" type="date" required /></label>
        {selectedBeneficiary?.role === "employee" ? <fieldset className="merchant-picker"><legend>Allowed merchant types</legend><p className="muted">Choose verified merchants permitted for {selectedBeneficiary.full_name}.</p>
          {Object.entries(groupedMerchants).length === 0 ? <p className="empty">No verified merchants are available. Add merchants below and ask Finance to verify them.</p> : Object.entries(groupedMerchants).map(([category, categoryMerchants]) => <div className="merchant-category" key={category}><strong>{category}</strong>{categoryMerchants.map((merchant) => <label className="merchant-option" key={merchant.id}><input type="checkbox" name="merchants" value={merchant.merchant_code} />{merchant.name} <span>{merchant.merchant_code} · MCC {merchant.mcc} · {merchantType(merchant.mcc).description}</span></label>)}</div>)}
        </fieldset> : selectedBeneficiary?.role === "vendor" ? <p className="muted policy-hint">Vendor policies use milestone escrow and do not authorize merchant payments.</p> : <p className="muted policy-hint">Choose an employee to set their allowed merchant types.</p>}
        <button className="button primary" disabled={working}>Submit policy for approval</button></form>
    </section>
    <section className="panel"><h2>Allocate simulated balance</h2><p className="muted">Only active, Finance-approved policies are available for allocation.</p>
      <form className="payment-form" onSubmit={allocate}><label>Beneficiary<select name="owner" required value={allocationOwnerId} onChange={(event) => { setAllocationOwnerId(event.target.value); setAllocationPolicyId(""); }}><option value="" disabled>Choose beneficiary</option>{employees.map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name} · {employee.role}</option>)}</select></label><label>Active policy<select name="policy" required value={allocationPolicyId} onChange={(event) => setAllocationPolicyId(event.target.value)} disabled={!allocationOwnerId}><option value="" disabled>Choose policy</option>{allocationPolicies.map((policy) => <option value={policy.id} key={policy.id}>{policy.name}</option>)}</select></label><label>Amount (₹)<input name="allocation" type="number" min="0.01" step="0.01" required /></label><label>Expiry date<input name="expiry" type="date" required /></label><button className="button secondary" type="submit" disabled={working}>Allocate funds</button></form>
    </section>
    <section className="panel"><h2>Transfer employee allocation</h2><p className="muted">Transfers keep the token balance intact and write a signed ledger entry.</p>
      <form className="payment-form" onSubmit={transfer}><label>Active employee token<select name="token_uid" required defaultValue=""><option value="" disabled>Choose allocation</option>{tokens.filter((token) => token.status === "active" && Number(token.remaining) > 0).map((token) => <option value={token.token_uid} key={token.token_uid}>{token.policy} · {money(token.remaining)} remaining</option>)}</select></label><label>New employee<select name="new_owner" required defaultValue=""><option value="" disabled>Choose employee</option>{employees.filter((employee) => employee.role === "employee").map((employee) => <option value={employee.id} key={employee.id}>{employee.full_name}</option>)}</select></label><button className="button secondary" type="submit" disabled={working}>Transfer token</button></form>
    </section>
    <section className="panel"><h2>Verified merchant directory</h2><p className="muted">New merchants require a Finance verification before payments are authorized.</p>
      <div className="table-scroll" role="region" aria-label="Merchant directory; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Merchant</th><th>Code</th><th>MCC</th><th>Merchant type</th><th>Verification</th></tr></thead><tbody>{merchants.map((merchant) => <tr key={merchant.id}><td>{merchant.name}</td><td>{merchant.merchant_code}</td><td>{merchant.mcc}</td><td>{merchantType(merchant.mcc).description}</td><td>{merchant.verified ? "Verified" : "Awaiting Finance"}</td></tr>)}</tbody></table></div>
      <form className="payment-form merchant-form" onSubmit={createMerchant}><label>Merchant code<input name="code" required /></label><label>Merchant name<input name="name" required /></label><label>Merchant type (MCC)<input name="mcc" list="merchant-mcc-options" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="Choose a type or enter a 4-digit MCC" required /><datalist id="merchant-mcc-options">{merchantTypes.map((type) => <option value={type.mcc} label={type.description} key={type.mcc} />)}</datalist></label><button className="button secondary" disabled={working}>Add merchant</button></form>
    </section>
  </div>;
}

function PlatformPanel({ organizations, settings, working, action }: {
  organizations: Organization[]; settings: PlatformSettings; working: boolean;
  action: (path: string, body?: object, method?: string) => Promise<boolean>;
}) {
  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    if (await action("/organizations", { name: values.get("name") })) event.currentTarget.reset();
  }
  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    await action("/platform/settings", { treasury_label: values.get("label"), treasury_balance: values.get("balance") }, "PATCH");
  }
  async function addAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const orgId = String(values.get("organization"));
    if (await action(`/organizations/${orgId}/admin`, { email: values.get("email"), full_name: values.get("name"), password: values.get("password") })) event.currentTarget.reset();
  }
  async function saveSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    const orgId = String(values.get("organization"));
    await action(`/organizations/${orgId}/subscription`, { plan: values.get("plan"), status: values.get("status") }, "PATCH");
  }
  return <div className="stack-layout">
    <section className="panel"><h2>Organization subscriptions</h2><p className="muted">Create and manage local PoC organizations. Subscription billing is not enabled.</p>
      <form className="payment-form" onSubmit={createOrganization}><label>Organization name<input name="name" required minLength={2} /></label><button className="button primary" disabled={working}>Create organization</button></form>
      <div className="table-scroll organization-table" role="region" aria-label="Organization subscriptions; scroll horizontally to view all columns" tabIndex={0}><table><thead><tr><th>Organization</th><th>Plan</th><th>Status</th></tr></thead><tbody>{organizations.map((org) => <tr key={org.id}><td>{org.name}</td><td>{org.plan}</td><td>{org.status}</td></tr>)}</tbody></table></div>
      {organizations.length > 0 && <><h3>Provision organization admin</h3><form className="payment-form" onSubmit={addAdmin}><label>Organization<select name="organization" required>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label><label>Admin name<input name="name" required /></label><label>Admin email<input name="email" type="email" required /></label><label>Temporary password<input name="password" type="password" required minLength={12} autoComplete="new-password" /></label><button className="button secondary" disabled={working}>Create admin</button></form>
      <form className="payment-form subscription-form" onSubmit={saveSubscription}><label>Organization<select name="organization" required>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label><label>Plan label<input name="plan" defaultValue="PoC" required /></label><label>Status<select name="status"><option value="active">Active</option><option value="suspended">Suspended</option></select></label><button className="button secondary" disabled={working}>Update subscription</button></form></>}
    </section>
    <section className="panel"><h2>Platform and treasury simulation</h2><p className="muted">These settings are labels and local simulation flags only; no treasury connection exists.</p>
      <form className="payment-form" onSubmit={saveSettings}><label>Treasury label<input name="label" defaultValue={settings.treasury_label?.value ?? "Local simulated treasury"} /></label><label>Unissued simulated balance (₹)<input name="balance" type="number" min="0.01" step="0.01" defaultValue={settings.treasury_balance?.value ?? "0.00"} required /></label><button className="button secondary" disabled={working}>Save settings</button></form>
    </section>
  </div>;
}

function ExportLinks() {
  const token = localStorage.getItem("erupeer-token");
  const [error, setError] = useState("");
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
