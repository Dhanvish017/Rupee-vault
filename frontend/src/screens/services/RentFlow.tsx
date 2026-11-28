import { useState } from "react";
import { ChevronRightIcon } from "../../components/Icons";
import Switch from "../../components/Switch";
import { markOf, type Property } from "../../data/services";
import { GSTIN_REGEX } from "../../lib/upi";
import { properties } from "../../lib/stores";
import { inr } from "../../data/subscriptions";
import { paymentsFor, useLedger, type PaymentRequest } from "../../lib/ledger";
import { PaymentStep } from "./PayScreen";
import { Field, PendingApprovals, RecentPayments, SelectField, ServiceHeader, monthKey, monthName, rupeesToPaise } from "./shared";

interface Props {
  onExit: () => void;
}

/** Office Rent - monthly bank transfer to the landlord, with GST and TDS (Sec 194-I) worked out. */
export default function RentFlow({ onExit }: Props) {
  const ledger = useLedger();
  const mine = paymentsFor(ledger, "rent");
  const props = properties.use();
  const [adding, setAdding] = useState(false);
  const [prop, setProp] = useState<Property | null>(null);
  const [month, setMonth] = useState(monthKey());
  const [standing, setStanding] = useState(false);
  const [paying, setPaying] = useState(false);

  const now = new Date();
  const months = [-1, 0, 1].map((o) => monthKey(new Date(now.getFullYear(), now.getMonth() + o, 1)));
  const statusOf = (p: Property, m: string) => {
    const hit = mine.find((x) => x.ref === `${p.id}|${m}` && (x.status === "success" || x.status === "waiting_approval"));
    return hit ? (hit.status === "success" ? "Paid" : "Awaiting approval") : null;
  };

  if (adding) return <AddProperty onClose={() => setAdding(false)} />;

  if (prop) {
    const rent = prop.monthlyRentPaise;
    const gst = Math.round((rent * prop.gstRate) / 100);
    const tds = Math.round((rent * prop.tdsRate) / 100);
    const net = rent + gst - tds;
    const already = statusOf(prop, month);

    if (paying) {
      const request: PaymentRequest = {
        serviceId: "rent",
        serviceLabel: "Office Rent",
        payeeName: prop.landlord,
        payeeMark: prop.mark,
        title: `Rent · ${monthName(month)}`,
        lines: [
          { label: "Monthly rent", paise: rent },
          ...(gst ? [{ label: `GST (${prop.gstRate}%)`, paise: gst }] : []),
          { label: `TDS (${prop.tdsRate}%, Sec 194-I)`, paise: tds, minus: true },
        ],
        totalPaise: net,
        rail: "Rent",
        ref: `${prop.id}|${month}`,
        meta: [
          { label: "Property", value: prop.name },
          { label: "Month", value: monthName(month) },
          { label: "Landlord account", value: `•••• ${prop.account.slice(-4)} · ${prop.ifsc}` },
          ...(standing ? [{ label: "Standing instruction", value: "Repeat monthly" }] : []),
        ],
      };
      return (
        <PaymentStep
          request={request}
          onBack={() => setPaying(false)}
          onFinish={() => {
            setPaying(false);
            setProp(null);
          }}
          doneLabel="Back to Office Rent"
        />
      );
    }

    return (
      <div className="screen screen--subs screen--has-bar">
        <ServiceHeader title={prop.name} sub={prop.landlord} onBack={() => setProp(null)} />
        <main className="cat-body subs-body">
          <div className="prof-form">
            <SelectField
              label="Rent for"
              value={month}
              onChange={setMonth}
              options={months.map((m) => ({ value: m, label: monthName(m) }))}
            />
          </div>
          {already && <p className="callout"><strong>{already}.</strong> Rent for {monthName(month)} is already {already === "Paid" ? "paid" : "submitted"}; a second payment will be blocked.</p>}

          <dl className="breakup breakup--card">
            <div><dt>Monthly rent</dt><dd>{inr(rent)}</dd></div>
            {gst > 0 && <div><dt>GST ({prop.gstRate}%)</dt><dd>{inr(gst)}</dd></div>}
            <div><dt>TDS ({prop.tdsRate}%, Sec 194-I)</dt><dd>- {inr(tds)}</dd></div>
            <div className="breakup__total"><dt>Net transfer to landlord</dt><dd>{inr(net)}</dd></div>
          </dl>
          <p className="subs-note">
            TDS is withheld from the landlord and deposited with the government. {prop.gstin ? `Landlord GSTIN ${prop.gstin}.` : "Landlord is not GST-registered, so no GST is charged."}
          </p>

          <div className="toggle-row">
            <div>
              <p className="autopay__title">Repeat every month</p>
              <p className="autopay__sub">Sets up a standing instruction with the bank. Each transfer above ₹1,00,000 still needs approval.</p>
            </div>
            <Switch checked={standing} onChange={setStanding} label="Repeat every month" />
          </div>
        </main>
        <div className="pay-bar">
          <div className="pay-bar__total"><span>Net transfer</span><strong>{inr(net)}</strong></div>
          <button type="button" className="btn btn--primary pay-bar__btn" onClick={() => setPaying(true)} disabled={!!already}>
            {already ?? "Continue"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen screen--subs">
      <ServiceHeader title="Office Rent" sub="Monthly bank transfer to the landlord" onBack={onExit} />
      <main className="cat-body subs-body">
        <PendingApprovals payments={mine} />
        <h2 className="subs-h">Your offices · {monthName(monthKey())}</h2>
        {props.length === 0 && <p className="cat-empty">No properties yet. Add your first office to start paying rent.</p>}
        <ul className="subs-list">
          {props.map((p) => {
            const st = statusOf(p, monthKey());
            return (
              <li key={p.id}>
                <button type="button" className="subs-row" onClick={() => setProp(p)}>
                  <span className="mark">{p.mark}</span>
                  <span className="subs-row__text">
                    <span className="subs-row__name">{p.name}</span>
                    <span className="subs-row__sub">{p.landlord} · {inr(p.monthlyRentPaise)}/mo</span>
                  </span>
                  <span className={`pill ${st === "Paid" ? "pill--success" : st ? "pill--waiting_approval" : "pill--due"}`}>{st ?? "Due"}</span>
                  <ChevronRightIcon size={18} className="subs-row__chev" />
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn btn--outline" style={{ marginTop: 12 }} onClick={() => setAdding(true)}>
          + Add an office / property
        </button>
        <RecentPayments payments={mine} />
      </main>
    </div>
  );
}

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function AddProperty({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ name: "", landlord: "", rent: "", gstRate: "0", gstin: "", account: "", ifsc: "" });
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const rent = rupeesToPaise(f.rent);
  const bad = {
    name: f.name.trim().length < 2,
    landlord: f.landlord.trim().length < 2,
    rent: !Number.isFinite(rent) || rent < 100,
    gstin: Number(f.gstRate) > 0 && !GSTIN_REGEX.test(f.gstin.trim()),
    account: !/^\d{9,18}$/.test(f.account.trim()),
    ifsc: !IFSC.test(f.ifsc.trim()),
  };
  const e = (k: keyof typeof bad, msg: string) => (touched && bad[k] ? msg : null);
  const save = async () => {
    setTouched(true);
    if (Object.values(bad).some(Boolean)) return;
    setSaving(true);
    setSaveError(null);
    try {
      await properties.add({
        name: f.name.trim(), landlord: f.landlord.trim(), mark: markOf(f.landlord), monthlyRentPaise: rent,
        gstRate: Number(f.gstRate), tdsRate: 10, gstin: f.gstin.trim(), account: f.account.trim(), ifsc: f.ifsc.trim(),
      });
      onClose();
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="screen screen--subs">
      <ServiceHeader title="Add property" sub="Office Rent" onBack={onClose} />
      <main className="cat-body subs-body">
        <div className="prof-form">
          <Field label="Property name" value={f.name} onChange={(v) => setF({ ...f, name: v })} placeholder="e.g. Head Office - 4th Floor" error={e("name", "Enter a name")} />
          <Field label="Landlord name" value={f.landlord} onChange={(v) => setF({ ...f, landlord: v })} error={e("landlord", "Enter the landlord's name")} />
          <Field label="Monthly rent" prefix="₹" inputMode="decimal" value={f.rent} onChange={(v) => setF({ ...f, rent: v })} error={e("rent", "Enter the monthly rent")} />
          <SelectField label="GST on rent" value={f.gstRate} onChange={(v) => setF({ ...f, gstRate: v })} options={[{ value: "0", label: "No GST (landlord not registered)" }, { value: "18", label: "18%" }]} />
          {Number(f.gstRate) > 0 && <Field label="Landlord GSTIN" upper maxLength={15} value={f.gstin} onChange={(v) => setF({ ...f, gstin: v })} error={e("gstin", "Enter a valid 15-character GSTIN")} />}
          <Field label="Account number" inputMode="numeric" maxLength={18} value={f.account} onChange={(v) => setF({ ...f, account: v.replace(/\D/g, "") })} error={e("account", "Enter 9 to 18 digits")} />
          <Field label="IFSC" upper maxLength={11} value={f.ifsc} onChange={(v) => setF({ ...f, ifsc: v })} error={e("ifsc", "Enter a valid IFSC")} />
          {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
          <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save property"}</button>
        </div>
      </main>
    </div>
  );
}
