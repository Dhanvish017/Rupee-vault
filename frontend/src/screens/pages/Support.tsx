import { useEffect, useState } from "react";
import StatusBar from "../../components/StatusBar";
import { ChevronLeftIcon } from "../../components/Icons";
import { useGateway } from "../../lib/gateway";
import { goTo } from "../../lib/nav";

const FAQ: { q: string; a: string }[] = [
  { q: "Why does the payment screen say Razorpay is not connected?", a: "Open Settings → Razorpay Gateway and save your Key ID and Key Secret. Use test keys (rzp_test_…) until you are ready to go live." },
  { q: "Which cards / UPI IDs work in test mode?", a: "Card 4111 1111 1111 1111 with any future expiry and any CVV, or UPI ID success@razorpay. No real money moves in test mode." },
  { q: "My payment is stuck on “Waiting for approval”.", a: "Payments above ₹1,00,000, and all salary and security-agency payments, need a second approver. Open Approval in the menu and tap Approve & pay - Razorpay opens at that moment." },
  { q: "I closed the Razorpay popup. Was I charged?", a: "No. Closing the popup before paying does not charge you and no record is created. Start the payment again when ready." },
  { q: "Can I pay the same bill twice by mistake?", a: "No. Each bill, invoice or month has a unique key. An identical payment that is already paid or awaiting approval is blocked." },
  { q: "A payment failed but money left my account.", a: "Razorpay refunds failed debits automatically, usually within 5–7 working days. Contact us with the Razorpay payment ID from History so we can trace it." },
  { q: "Does Razorpay send the money to my vendor or landlord?", a: "Checkout collects the payment into your Razorpay account. Paying out to vendors, landlords and employees needs RazorpayX Payouts, which is a separate product you can enable later." },
];

export default function Support({ onBack }: { onBack: () => void }) {
  const { cfg, loading, error: gatewayError } = useGateway();
  const [server, setServer] = useState<"checking" | "up" | "down">("checking");
  const [open, setOpen] = useState<number | null>(0);

  useEffect(() => {
    fetch("/api/health").then((r) => setServer(r.ok ? "up" : "down")).catch(() => setServer("down"));
  }, []);

  const rows: { label: string; ok: boolean | null; detail: string }[] = [
    { label: "Payment server", ok: server === "checking" ? null : server === "up", detail: server === "up" ? "Running" : server === "down" ? "Not reachable - start the FastAPI backend" : "Checking…" },
    { label: "Gateway config", ok: gatewayError ? null : loading ? null : !!cfg?.configured, detail: gatewayError ? "Status unavailable - retry from Settings" : loading ? "Checking…" : cfg?.configured ? `Saved (${cfg.mode} mode); payments remain disabled` : "No config saved - add keys in Settings" },
  ];

  return (
    <div className="screen screen--subs">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back"><ChevronLeftIcon size={22} /></button>
          <div>
            <h1 className="cat-title">Support</h1>
            <p className="subs-head-sub">Answers and system status</p>
          </div>
        </div>
      </header>
      <main className="cat-body subs-body page-body">
        <section className="set-card">
          <h2>System status</h2>
          <ul className="status-list">
            {rows.map((r) => (
              <li key={r.label}>
                <span className={`side__dot ${r.ok === null ? "" : r.ok ? "dot--ok" : "dot--bad"}`} aria-hidden="true" />
                <span><strong>{r.label}</strong><small>{r.detail}</small></span>
              </li>
            ))}
          </ul>
          {!cfg?.configured && !loading && <button type="button" className="btn btn--outline" onClick={() => goTo("settings")}>Open Settings</button>}
        </section>

        <section className="set-card">
          <h2>Frequently asked questions</h2>
          <ul className="faq">
            {FAQ.map((f, i) => (
              <li key={f.q}>
                <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                  <span>{f.q}</span><span aria-hidden="true">{open === i ? "−" : "+"}</span>
                </button>
                {open === i && <p>{f.a}</p>}
              </li>
            ))}
          </ul>
        </section>

        <section className="set-card">
          <h2>Still stuck?</h2>
          <p className="subs-note" style={{ marginTop: 0 }}>Send us the details - include the Razorpay payment ID from History if it is about a payment.</p>
          <button type="button" className="btn btn--primary" onClick={() => goTo("contact")}>Contact us</button>
        </section>
      </main>
    </div>
  );
}
