import { useState } from "react";
import { ChevronRightIcon, PlugIcon } from "../../components/Icons";
import { markOf, type Vendor } from "../../data/services";
import { inr } from "../../data/subscriptions";
import { refreshCompanyData } from "../../lib/companyData";
import { paymentsFor, useLedger, type PaymentRequest } from "../../lib/ledger";
import { vendors } from "../../lib/stores";
import { GSTIN_REGEX } from "../../lib/upi";
import { lookupIfsc } from "../../lib/utilityApis";
import { PaymentStep } from "./PayScreen";
import {
  Field,
  PendingApprovals,
  RecentPayments,
  SelectField,
  ServiceHeader,
  monthKey,
  monthName,
  rupeesToPaise,
} from "./shared";

type VendorSvc = "housekeeping" | "catering" | "maintenance";
type Step = "list" | "add" | "invoice" | "pay";

const TITLES: Record<VendorSvc, { title: string; sub: string; blurb: string }> = {
  housekeeping: {
    title: "Housekeeping",
    sub: "Facility cleaning & janitorial providers",
    blurb: "Add housekeeping providers with bank details, enter invoice amounts, and record payments directly to history.",
  },
  catering: {
    title: "Catering",
    sub: "Cafeteria & corporate meal providers",
    blurb: "Add catering providers with bank details and pay monthly invoices.",
  },
  maintenance: {
    title: "Office Maintenance",
    sub: "Repairs, HVAC & facility upkeep providers",
    blurb: "Add maintenance providers with bank details and pay service invoices.",
  },
};

export default function VendorServiceFlow({
  serviceId = "housekeeping",
  onExit,
}: {
  serviceId?: VendorSvc;
  onExit: () => void;
}) {
  const cfg = TITLES[serviceId];
  const ledger = useLedger();
  const mine = paymentsFor(ledger, serviceId);
  const saved = vendors.use().filter((v) => v.serviceId === serviceId);

  const [step, setStep] = useState<Step>("list");
  const [selectedVendor, setSelectedVendor] = useState<Vendor | null>(null);
  const [period, setPeriod] = useState(monthKey());
  const [invoiceNo, setInvoiceNo] = useState("");
  const [amount, setAmount] = useState("");
  const [touched, setTouched] = useState(false);

  const now = new Date();
  const periods = [-2, -1, 0].map((o) => monthKey(new Date(now.getFullYear(), now.getMonth() + o, 1)));
  const basePaise = rupeesToPaise(amount);
  const amtOk = Number.isFinite(basePaise) && basePaise >= 100;

  if (step === "add") {
    return (
      <AddProviderForm
        serviceId={serviceId}
        serviceTitle={cfg.title}
        onClose={() => setStep("list")}
        onAdded={(v) => {
          setSelectedVendor(v);
          setAmount("");
          setInvoiceNo(`INV-${period.replace("-", "")}-${Math.floor(100 + Math.random() * 900)}`);
          setTouched(false);
          setStep("invoice");
        }}
      />
    );
  }

  if (step === "pay" && selectedVendor && amtOk) {
    const gstPaise = Math.round((basePaise * selectedVendor.gstRate) / 100);
    const tdsPaise = Math.round((basePaise * selectedVendor.tds.rate) / 100);
    const netPaise = Math.max(100, basePaise + gstPaise - tdsPaise);
    const cleanInvoice = invoiceNo.trim() || `${selectedVendor.id}_${period}`;

    const request: PaymentRequest = {
      serviceId,
      serviceLabel: cfg.title,
      payeeName: selectedVendor.name,
      payeeMark: selectedVendor.mark,
      title: `${cfg.title} · ${monthName(period)}`,
      lines: [
        { label: "Service charges", paise: basePaise },
        ...(gstPaise > 0 ? [{ label: `GST (${selectedVendor.gstRate}%)`, paise: gstPaise }] : []),
        ...(tdsPaise > 0
          ? [{ label: `TDS (${selectedVendor.tds.rate}%, ${selectedVendor.tds.section})`, paise: tdsPaise, minus: true }]
          : []),
      ],
      totalPaise: netPaise,
      rail: `${cfg.title} Bank Transfer`,
      ref: `${selectedVendor.id}|${cleanInvoice}|${period}`,
      meta: [
        { label: "Provider", value: selectedVendor.name },
        { label: "Period", value: monthName(period) },
        { label: "Invoice", value: cleanInvoice },
        { label: "Bank account", value: `${selectedVendor.account} · ${selectedVendor.ifsc}` },
        ...(selectedVendor.gstin ? [{ label: "GSTIN", value: selectedVendor.gstin }] : []),
      ],
    };

    return (
      <PaymentStep
        request={request}
        onBack={() => setStep("invoice")}
        onFinish={() => {
          void refreshCompanyData().catch(() => {});
          setStep("list");
          setSelectedVendor(null);
        }}
        doneLabel={`Back to ${cfg.title}`}
      />
    );
  }

  if (step === "invoice" && selectedVendor) {
    const gstPaise = amtOk ? Math.round((basePaise * selectedVendor.gstRate) / 100) : 0;
    const tdsPaise = amtOk ? Math.round((basePaise * selectedVendor.tds.rate) / 100) : 0;
    const netPaise = amtOk ? Math.max(100, basePaise + gstPaise - tdsPaise) : 0;

    return (
      <div className="screen screen--subs screen--has-bar">
        <ServiceHeader title={selectedVendor.name} sub={`${cfg.title} · Bank payout`} onBack={() => setStep("list")} />
        <main className="cat-body subs-body">
          <dl className="breakup breakup--card" style={{ marginBottom: 14 }}>
            <div><dt>Provider</dt><dd>{selectedVendor.name}</dd></div>
            <div><dt>Bank Account</dt><dd>{selectedVendor.account}</dd></div>
            <div><dt>IFSC Code</dt><dd>{selectedVendor.ifsc}</dd></div>
            {selectedVendor.note && <div><dt>Details</dt><dd>{selectedVendor.note}</dd></div>}
            {selectedVendor.gstin && <div><dt>GSTIN</dt><dd>{selectedVendor.gstin}</dd></div>}
          </dl>

          <div className="prof-form">
            <SelectField
              label="Billing period"
              value={period}
              onChange={setPeriod}
              options={periods.map((m) => ({ value: m, label: monthName(m) }))}
            />
            <Field
              label="Invoice / Bill number"
              value={invoiceNo}
              onChange={setInvoiceNo}
              placeholder="e.g. INV-2026-001"
              maxLength={32}
              hint="Each invoice reference prevents accidental duplicate payment."
            />
            <Field
              label="Invoice amount"
              prefix="₹"
              inputMode="decimal"
              value={amount}
              onChange={setAmount}
              placeholder="0"
              error={touched && !amtOk ? "Enter a valid amount (minimum ₹1)" : null}
            />
          </div>

          {amtOk && (gstPaise > 0 || tdsPaise > 0) && (
            <dl className="breakup breakup--card" style={{ marginTop: 14 }}>
              <div><dt>Base amount</dt><dd>{inr(basePaise)}</dd></div>
              {gstPaise > 0 && <div><dt>GST ({selectedVendor.gstRate}%)</dt><dd>{inr(gstPaise)}</dd></div>}
              {tdsPaise > 0 && <div><dt>TDS ({selectedVendor.tds.rate}%, {selectedVendor.tds.section})</dt><dd>- {inr(tdsPaise)}</dd></div>}
              <div className="breakup__total"><dt>Net payable</dt><dd>{inr(netPaise)}</dd></div>
            </dl>
          )}
        </main>

        <div className="pay-bar">
          <div className="pay-bar__total">
            <span>Net payable</span>
            <strong>{amtOk ? inr(netPaise) : "₹0"}</strong>
          </div>
          <button
            type="button"
            className="btn btn--primary pay-bar__btn"
            onClick={() => {
              setTouched(true);
              if (amtOk) setStep("pay");
            }}
          >
            Continue to Payment
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen screen--subs">
      <ServiceHeader title={cfg.title} sub={cfg.sub} onBack={onExit} />
      <main className="cat-body subs-body">
        <p className="subs-note" style={{ marginTop: 14 }}>{cfg.blurb}</p>
        <PendingApprovals payments={mine} />

        <h2 className="subs-h">Your providers</h2>
        <ul className="subs-list">
          {saved.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className="subs-row"
                onClick={() => {
                  setSelectedVendor(v);
                  setAmount("");
                  setInvoiceNo(`INV-${period.replace("-", "")}-${Math.floor(100 + Math.random() * 900)}`);
                  setTouched(false);
                  setStep("invoice");
                }}
              >
                <span className="mark">{v.mark}</span>
                <span className="subs-row__text">
                  <span className="subs-row__name">{v.name}</span>
                  <span className="subs-row__sub">
                    {v.account} · {v.ifsc}
                    {v.note ? ` · ${v.note}` : ""}
                  </span>
                </span>
                <ChevronRightIcon size={18} className="subs-row__chev" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="subs-row subs-row--add" onClick={() => setStep("add")}>
              <span className="mark mark--soft"><PlugIcon size={20} /></span>
              <span className="subs-row__text">
                <span className="subs-row__name">Add provider</span>
                <span className="subs-row__sub">
                  {saved.length === 0 ? "Add provider & bank details to make a payment" : "Save another provider & bank account"}
                </span>
              </span>
              <ChevronRightIcon size={18} className="subs-row__chev" />
            </button>
          </li>
        </ul>

        <RecentPayments payments={mine} />
      </main>
    </div>
  );
}

function AddProviderForm({
  serviceId,
  serviceTitle,
  onClose,
  onAdded,
}: {
  serviceId: VendorSvc;
  serviceTitle: string;
  onClose: () => void;
  onAdded: (v: Vendor) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    accountNumber: "",
    ifsc: "",
    bankName: "",
    gstin: "",
    gstRate: "0",
    tdsRate: "0",
    note: "",
  });
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lookingUpIfsc, setLookingUpIfsc] = useState(false);
  const [ifscBranch, setIfscBranch] = useState<string | null>(null);

  const handleIfscChange = (val: string) => {
    const code = val.toUpperCase().trim();
    setForm((prev) => ({ ...prev, ifsc: code }));
    if (code.length === 11 && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) {
      setLookingUpIfsc(true);
      void lookupIfsc(code)
        .then((res) => {
          setForm((prev) => ({ ...prev, bankName: res.bank || prev.bankName }));
          setIfscBranch(`${res.branch}, ${res.city}`);
        })
        .catch(() => {})
        .finally(() => setLookingUpIfsc(false));
    } else {
      setIfscBranch(null);
    }
  };

  const invalid = {
    name: form.name.trim().length < 2,
    accountNumber: !/^\d{9,18}$/.test(form.accountNumber.trim()),
    ifsc: !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.ifsc.trim().toUpperCase()),
    bankName: form.bankName.trim().length < 2,
    gstin: form.gstin.trim().length > 0 && !GSTIN_REGEX.test(form.gstin.trim().toUpperCase()),
  };
  const err = (k: keyof typeof invalid, m: string) => (touched && invalid[k] ? m : null);

  const save = async () => {
    setTouched(true);
    if (Object.values(invalid).some(Boolean)) return;
    setSaveError(null);
    setSaving(true);
    try {
      const created = await vendors.add({
        serviceId,
        name: form.name.trim(),
        mark: markOf(form.name),
        gstin: form.gstin.trim().toUpperCase(),
        account: form.accountNumber.trim(),
        ifsc: form.ifsc.trim().toUpperCase(),
        gstRate: Number(form.gstRate) || 0,
        tds: { section: "Sec 194C", rate: Number(form.tdsRate) || 0 },
        note: [form.bankName.trim(), form.note.trim()].filter(Boolean).join(" · "),
      });
      onAdded(created);
    } catch (e) {
      setSaveError((e as Error).message || "Could not save provider");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="screen screen--subs">
      <ServiceHeader title={`Add ${serviceTitle.toLowerCase()} provider`} sub="Provider & bank account details" onBack={onClose} />
      <main className="cat-body subs-body">
        <div className="prof-form">
          <Field
            label="Provider / agency name *"
            value={form.name}
            onChange={(v) => setForm({ ...form, name: v })}
            placeholder={
              serviceId === "catering"
                ? "e.g. SpiceBox Corporate Catering"
                : serviceId === "maintenance"
                  ? "e.g. SwiftFix Facility Care"
                  : "e.g. CleanCare Facility Services"
            }
            error={err("name", "Enter the provider name")}
            maxLength={100}
          />
          <Field
            label="Bank account number *"
            value={form.accountNumber}
            onChange={(v) => setForm({ ...form, accountNumber: v.replace(/\D/g, "") })}
            placeholder="9 to 18 digits"
            inputMode="numeric"
            maxLength={18}
            error={err("accountNumber", "Enter a valid 9–18 digit bank account number")}
            hint="Encrypted in SQLite and masked in UI"
          />
          <Field
            label="IFSC code *"
            value={form.ifsc}
            onChange={handleIfscChange}
            placeholder="e.g. HDFC0001234"
            upper
            maxLength={11}
            error={err("ifsc", "Enter a valid 11-character IFSC code")}
            hint={lookingUpIfsc ? "⚡ Looking up bank…" : ifscBranch ? `✓ ${ifscBranch}` : "11-character bank IFSC"}
          />
          <Field
            label="Bank name *"
            value={form.bankName}
            onChange={(v) => setForm({ ...form, bankName: v })}
            placeholder="e.g. HDFC Bank"
            maxLength={100}
            error={err("bankName", "Enter the bank name")}
          />
          <Field
            label="GSTIN (optional)"
            value={form.gstin}
            onChange={(v) => setForm({ ...form, gstin: v.toUpperCase() })}
            placeholder="15-character GSTIN"
            upper
            maxLength={15}
            error={err("gstin", "Invalid 15-character GSTIN format")}
          />
          <SelectField
            label="GST rate"
            value={form.gstRate}
            onChange={(v) => setForm({ ...form, gstRate: v })}
            options={[
              { value: "0", label: "0% (Direct / No GST)" },
              { value: "5", label: "5% GST" },
              { value: "12", label: "12% GST" },
              { value: "18", label: "18% GST" },
            ]}
          />
          <SelectField
            label="TDS deduction (Sec 194C)"
            value={form.tdsRate}
            onChange={(v) => setForm({ ...form, tdsRate: v })}
            options={[
              { value: "0", label: "0% (No TDS)" },
              { value: "1", label: "1% Individual / HUF" },
              { value: "2", label: "2% Company / Firm" },
            ]}
          />
          <Field
            label="Service description (optional)"
            value={form.note}
            onChange={(v) => setForm({ ...form, note: v })}
            placeholder={
              serviceId === "catering"
                ? "e.g. Monthly office catering contract"
                : serviceId === "maintenance"
                  ? "e.g. Monthly HVAC & repair AMC"
                  : "e.g. Daily office cleaning contract"
            }
            maxLength={120}
          />
          {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
          <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save provider & proceed to pay"}
          </button>
        </div>
      </main>
    </div>
  );
}
