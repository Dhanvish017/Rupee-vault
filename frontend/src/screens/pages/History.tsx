import { useMemo, useState } from "react";
import BottomNav, { type NavId } from "../../components/BottomNav";
import { SearchIcon } from "../../components/Icons";
import { fmtDate, inr } from "../../data/subscriptions";
import { METHOD_LABEL, useLedger, type PayStatus } from "../../lib/ledger";
import { STATUS_LABEL, ServiceHeader } from "../services/shared";

const FILTERS: { id: "all" | PayStatus; label: string }[] = [
  { id: "all", label: "All" },
  { id: "success", label: "Paid" },
  { id: "waiting_approval", label: "Waiting" },
  { id: "failed", label: "Failed" },
  { id: "rejected", label: "Rejected" },
  { id: "legacy_unverified", label: "Imported" },
];

const csvCell = (v: string | number | undefined) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function History({ onBack, onNavigate }: { onBack: () => void; onNavigate: (id: NavId) => void }) {
  const { payments } = useLedger();
  const [filter, setFilter] = useState<"all" | PayStatus>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return payments.filter((p) => (filter === "all" || p.status === filter) && (!s || `${p.payeeName} ${p.title} ${p.serviceLabel} ${p.gatewayPaymentId ?? ""}`.toLowerCase().includes(s)));
  }, [payments, filter, q]);

  const exportCsv = () => {
    const head = ["Date", "Payee", "Service", "Description", "Amount (INR)", "Status", "Reference", "Razorpay payment ID", "Method"];
    const lines = rows.map((p) => [p.updatedAt, p.payeeName, p.serviceLabel, p.title, (p.totalPaise / 100).toFixed(2), STATUS_LABEL[p.status], p.txnId, p.gatewayPaymentId, p.gatewayMethod].map(csvCell).join(","));
    const url = URL.createObjectURL(new Blob([[head.map(csvCell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `eruppee-payments-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="screen screen--subs screen--page screen--history">
      <ServiceHeader title="History" sub="Every payment, newest first" onBack={onBack}>
        <div className="cat-search-wrap">
          <div className="cat-search" role="search">
            <SearchIcon size={21} className="cat-search__icon" />
            <input type="search" placeholder="Search payee, service or payment ID" aria-label="Search payments" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </ServiceHeader>
      <main className="cat-body subs-body page-body">
        <div className="filter-row">
          <div className="chips chips--filter" role="tablist" aria-label="Filter by status">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={filter === f.id ? "on" : ""} onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>
          <button type="button" className="hist-export-btn" onClick={exportCsv} disabled={rows.length === 0}>Export CSV</button>
        </div>

        {rows.length === 0 ? (
          <p className="cat-empty">{payments.length === 0 ? "No payments yet. Pay a bill or invoice and it will appear here." : "No payments match your filter."}</p>
        ) : (
          <ul className="subs-list">
            {rows.map((p) => (
              <li key={p.id} className="hist">
                <button type="button" className="hist__row" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                  <span className="mark">{p.payeeMark}</span>
                  <span className="subs-row__text">
                    <span className="subs-row__name">{p.payeeName}</span>
                    <span className="subs-row__sub">{p.title} · {fmtDate(p.updatedAt)}</span>
                  </span>
                  <span className="recent__right">
                    <strong>{inr(p.totalPaise)}</strong>
                    <span className={`pill pill--${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  </span>
                </button>
                {open === p.id && (
                  <dl className="receipt-dl hist__detail">
                    <div><dt>Service</dt><dd>{p.serviceLabel}</dd></div>
                    {p.meta.map((m) => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}
                    {p.legacySource === "browser_storage"
                      ? <div><dt>Record source</dt><dd>Imported from this browser; not verified against Razorpay.</dd></div>
                      : <div><dt>Paid via</dt><dd>{METHOD_LABEL[p.methodId]}{p.gatewayMethod ? ` · ${p.gatewayMethod.toUpperCase()}` : ""}</dd></div>}
                    <div><dt>Reference</dt><dd className="mono">{p.txnId}</dd></div>
                    {p.gatewayPaymentId && <div><dt>Razorpay payment ID</dt><dd className="mono">{p.gatewayPaymentId}</dd></div>}
                    {p.gatewayMode === "test" && <div><dt>Mode</dt><dd>Test (no real money)</dd></div>}
                    {p.failReason && <div><dt>Reason</dt><dd>{p.failReason}</dd></div>}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
      <BottomNav active="history" onNavigate={onNavigate} />
    </div>
  );
}
