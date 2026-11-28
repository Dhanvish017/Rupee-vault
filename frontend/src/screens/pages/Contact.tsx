import { useState } from "react";
import StatusBar from "../../components/StatusBar";
import { ChevronLeftIcon, MailIcon, PhoneIcon } from "../../components/Icons";
import { SUPPORT_EMAIL, SUPPORT_HOURS, SUPPORT_PHONE } from "../../config";
import { fmtDate, inr } from "../../data/subscriptions";
import { useLedger } from "../../lib/ledger";
import { Field, SelectField } from "../services/shared";

const TOPICS = ["Payment issue", "Razorpay setup", "Approval / access", "Billing question", "Feature request", "Other"];

export default function Contact({ onBack, defaultName, defaultEmail }: { onBack: () => void; defaultName: string; defaultEmail: string }) {
  const ledger = useLedger();
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [topic, setTopic] = useState(TOPICS[0]);
  const [payId, setPayId] = useState("");
  const [msg, setMsg] = useState("");
  const [touched, setTouched] = useState(false);

  const recent = ledger.payments.slice(0, 10);
  const bad = { name: name.trim().length < 2, email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), msg: msg.trim().length < 10 };

  const send = () => {
    setTouched(true);
    if (!SUPPORT_EMAIL || Object.values(bad).some(Boolean)) return;
    const p = ledger.payments.find((x) => x.id === payId);
    const body = [
      msg.trim(), "", "---", `From: ${name.trim()} <${email.trim()}>`,
      p ? `Payment: ${p.payeeName} · ${p.title} · ${inr(p.totalPaise)} · ${p.status}\nRef: ${p.txnId}${p.gatewayPaymentId ? `\nRazorpay payment ID: ${p.gatewayPaymentId}` : ""}` : "",
    ].filter(Boolean).join("\n");
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[Rupee Vault] ${topic}`)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div className="screen screen--subs">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back"><ChevronLeftIcon size={22} /></button>
          <div>
            <h1 className="cat-title">Contact Us</h1>
            <p className="subs-head-sub">We usually reply within one working day</p>
          </div>
        </div>
      </header>
      <main className="cat-body subs-body page-body">
        <section className="set-card">
          <h2>Reach us</h2>
          {SUPPORT_EMAIL || SUPPORT_PHONE ? (
            <ul className="status-list">
              {SUPPORT_EMAIL && <li><MailIcon size={20} /><span><strong>Email</strong><small><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></small></span></li>}
              {SUPPORT_PHONE && <li><PhoneIcon size={20} /><span><strong>Phone</strong><small><a href={`tel:${SUPPORT_PHONE.replace(/\s/g, "")}`}>{SUPPORT_PHONE}</a>{SUPPORT_HOURS ? ` · ${SUPPORT_HOURS}` : ""}</small></span></li>}
            </ul>
          ) : (
            <p className="callout callout--warn">Support contact details are not set yet. Add VITE_SUPPORT_EMAIL and VITE_SUPPORT_PHONE to your .env file (see .env.example) and restart.</p>
          )}
        </section>

        <section className="set-card">
          <h2>Send a message</h2>
          <div className="prof-form">
            <Field label="Your name" value={name} onChange={setName} error={touched && bad.name ? "Enter your name" : null} />
            <Field label="Email" value={email} onChange={setEmail} error={touched && bad.email ? "Enter a valid email" : null} />
            <SelectField label="Topic" value={topic} onChange={setTopic} options={TOPICS.map((t) => ({ value: t, label: t }))} />
            {recent.length > 0 && (
              <SelectField label="Related payment (optional)" value={payId} onChange={setPayId}
                options={[{ value: "", label: "None" }, ...recent.map((p) => ({ value: p.id, label: `${p.payeeName} · ${inr(p.totalPaise)} · ${fmtDate(p.createdAt)}` }))]} />
            )}
            <label className="prof-field">
              <span className="field-label">Message</span>
              <span className={`input input--area ${touched && bad.msg ? "input--error" : ""}`}>
                <textarea value={msg} onChange={(e) => setMsg(e.target.value)} rows={5} maxLength={1500} placeholder="What happened? What did you expect?" />
              </span>
              {touched && bad.msg && <span className="prof-err">Please add a few details (10+ characters)</span>}
            </label>
            <button type="button" className="btn btn--primary" onClick={send} disabled={!SUPPORT_EMAIL}>Send message</button>
            <p className="prof-hint">This opens your email app with the message filled in.</p>
          </div>
        </section>
      </main>
    </div>
  );
}
