import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { QRCodeCanvas } from "qrcode.react";
import StatusBar from "../components/StatusBar";
import { ChevronLeftIcon, CopyIcon, DownloadIcon, EditIcon, QrIcon } from "../components/Icons";
import type { CompanyProfile } from "../data/companyProfile";
import {
  EMAIL_REGEX,
  GSTIN_REGEX,
  MCC_REGEX,
  PAN_REGEX,
  PHONE_REGEX,
  buildUpiUri,
  isValidVpa,
  parseAmount,
} from "../lib/upi";

interface ProfileProps {
  profile: CompanyProfile;
  onSave: (p: CompanyProfile) => Promise<void> | void;
  onBack: () => void;
  /** Only finance/admin users should be able to edit; hide the Edit button otherwise */
  canEdit: boolean;
}

type Errors = Partial<Record<keyof CompanyProfile, string>>;

function validate(p: CompanyProfile): Errors {
  const e: Errors = {};
  if (p.companyName.trim().length < 2) e.companyName = "Enter the company name";
  if (!p.upiId.trim()) e.upiId = "Enter the company UPI ID";
  else if (!isValidVpa(p.upiId)) e.upiId = "Invalid UPI ID (e.g. acme@okhdfcbank)";
  if (p.gstin && !GSTIN_REGEX.test(p.gstin)) e.gstin = "Invalid GSTIN (15 characters)";
  if (p.pan && !PAN_REGEX.test(p.pan)) e.pan = "Invalid PAN (e.g. ABCDE1234F)";
  if (p.email && !EMAIL_REGEX.test(p.email)) e.email = "Invalid email address";
  if (p.phone && !PHONE_REGEX.test(p.phone)) e.phone = "Enter a 10-digit mobile number";
  if (p.mcc && !MCC_REGEX.test(p.mcc)) e.mcc = "MCC must be 4 digits";
  return e;
}

const normalise = (p: CompanyProfile): CompanyProfile => ({
  ...p,
  companyName: p.companyName.trim(),
  gstin: p.gstin.trim().toUpperCase(),
  pan: p.pan.trim().toUpperCase(),
  email: p.email.trim().toLowerCase(),
  phone: p.phone.replace(/\D/g, "").slice(-10),
  address: p.address.trim(),
  upiId: p.upiId.trim().toLowerCase(),
  mcc: p.mcc.trim(),
});

export default function Profile({ profile, onSave, onBack, canEdit }: ProfileProps) {
  const [editing, setEditing] = useState(canEdit && !profile.upiId); // first time -> straight to the form
  const [draft, setDraft] = useState<CompanyProfile>(profile);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(profile);
    setErrors({});
    setEditing(true);
  };

  const set = (k: keyof CompanyProfile) => (v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const clean = normalise(draft);
    const errs = validate(clean);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await onSave(clean);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="screen screen--profile">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button
            type="button"
            className="cat-back"
            onClick={editing && profile.upiId ? () => setEditing(false) : onBack}
            aria-label="Go back"
          >
            <ChevronLeftIcon size={22} />
          </button>
          <h1 className="cat-title">{editing ? "Edit Company Details" : "Company Profile"}</h1>
          {!editing && canEdit && (
            <button type="button" className="prof-edit" onClick={startEdit}>
              <EditIcon size={16} /> Edit
            </button>
          )}
        </div>
      </header>

      <main className="prof-body">
        {editing ? (
          <div className="prof-grid prof-grid--edit">
          {/* Live preview: regenerates on every keystroke from the unsaved draft */}
          <QrCard profile={normalise(draft)} preview />
          <form className="prof-card prof-form" onSubmit={submit} noValidate>
            <Field label="Company name" error={errors.companyName}>
              <input
                value={draft.companyName}
                onChange={(e) => set("companyName")(e.target.value)}
                autoComplete="organization"
                maxLength={99}
              />
            </Field>
            <Field
              label="Company UPI ID (VPA)"
              error={errors.upiId}
              hint="Payments scanned from the QR are credited to this account."
            >
              <input
                value={draft.upiId}
                onChange={(e) => set("upiId")(e.target.value)}
                placeholder="company@bank"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </Field>
            <div className="prof-row">
              <Field label="GSTIN (optional)" error={errors.gstin}>
                <input
                  value={draft.gstin}
                  onChange={(e) => set("gstin")(e.target.value.toUpperCase())}
                  maxLength={15}
                  autoCapitalize="characters"
                />
              </Field>
              <Field label="PAN (optional)" error={errors.pan}>
                <input
                  value={draft.pan}
                  onChange={(e) => set("pan")(e.target.value.toUpperCase())}
                  maxLength={10}
                  autoCapitalize="characters"
                />
              </Field>
            </div>
            <div className="prof-row">
              <Field label="Email (optional)" error={errors.email}>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => set("email")(e.target.value)}
                  autoComplete="email"
                />
              </Field>
              <Field label="Mobile (optional)" error={errors.phone}>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={draft.phone}
                  onChange={(e) => set("phone")(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  autoComplete="tel-national"
                />
              </Field>
            </div>
            <Field label="Merchant category code - MCC (optional)" error={errors.mcc}>
              <input
                inputMode="numeric"
                value={draft.mcc}
                onChange={(e) => set("mcc")(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="e.g. 7399"
              />
            </Field>
            <Field label="Registered address (optional)">
              <input value={draft.address} onChange={(e) => set("address")(e.target.value)} autoComplete="street-address" />
            </Field>

            <div className="prof-actions">
              {profile.upiId && (
                <button type="button" className="btn btn--outline" onClick={() => setEditing(false)} disabled={saving}>
                  Cancel
                </button>
              )}
              <button type="submit" className="btn btn--primary prof-save" disabled={saving}>
                {saving ? "Saving…" : "Save & generate QR"}
              </button>
            </div>
          </form>
          </div>
        ) : (
          <div className="prof-grid">
            <QrCard profile={profile} onEdit={canEdit ? startEdit : undefined} />
            <section className="prof-card" aria-label="Company details">
              <h2 className="prof-card__title">Company details</h2>
              <dl className="prof-dl">
                <Row k="Company name" v={profile.companyName} />
                <Row k="UPI ID" v={profile.upiId} />
                <Row k="GSTIN" v={profile.gstin} />
                <Row k="PAN" v={profile.pan} />
                <Row k="Email" v={profile.email} />
                <Row k="Mobile" v={profile.phone ? `+91 ${profile.phone}` : ""} />
                <Row k="MCC" v={profile.mcc} />
                <Row k="Address" v={profile.address} />
              </dl>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

/* ------------------------------ QR card ------------------------------ */

function QrCard({ profile, onEdit, preview = false }: { profile: CompanyProfile; onEdit?: () => void; preview?: boolean }) {
  const hiRes = useRef<HTMLCanvasElement>(null);
  const [amountRaw, setAmountRaw] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const amount = parseAmount(amountRaw);
  const amountInvalid = Number.isNaN(amount) || (amount !== undefined && (amount <= 0 || amount > 100000 * 100));
  const uri = buildUpiUri({
    vpa: profile.upiId,
    payeeName: profile.companyName,
    mcc: profile.mcc,
    amount: amountInvalid ? undefined : amount,
    note,
  });

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(profile.upiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  /** Branded PNG: white card + company name + UPI ID + QR (rendered from a 1024px canvas for print quality) */
  const download = () => {
    const qr = hiRes.current;
    if (!qr) return;
    const W = 1200;
    const H = 1500;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#1e1b4b";
    g.textAlign = "center";
    g.font = "700 56px Inter, system-ui, sans-serif";
    g.fillText(profile.companyName, W / 2, 150, W - 120);
    g.drawImage(qr, (W - 1024) / 2, 220, 1024, 1024);
    g.fillStyle = "#5b5a7a";
    g.font = "500 40px Inter, system-ui, sans-serif";
    g.fillText(profile.upiId, W / 2, 1320, W - 120);
    g.font = "500 30px Inter, system-ui, sans-serif";
    g.fillText("Scan with any UPI app to pay", W / 2, 1400);
    c.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${profile.companyName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-upi-qr.png`;
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  };

  // QR is generated only when the details can form a valid payment link
  const ready = isValidVpa(profile.upiId) && profile.companyName.trim().length >= 2;

  if (!ready) {
    return (
      <section className="prof-card prof-qr prof-qr--empty" aria-label="UPI QR">
        <QrIcon size={40} />
        <p>
          {preview
            ? "Enter the company name and a valid UPI ID - your QR appears here instantly."
            : "Add your company UPI ID to generate a payment QR."}
        </p>
        {onEdit && (
          <button type="button" className="btn btn--primary" onClick={onEdit}>
            Add UPI ID
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="prof-card prof-qr" aria-label="UPI QR">
      <h2 className="prof-card__title">{preview ? "Live QR preview" : "Receive payments"}</h2>
      <div className="prof-qr__frame">
        {/* Level "Q" keeps the code scannable with print wear; no logo overlay on purpose */}
        <QRCodeCanvas value={uri} size={220} level="Q" marginSize={2} className="prof-qr__canvas" />
      </div>
      <p className="prof-qr__name">{profile.companyName}</p>
      <p className="prof-qr__vpa">{profile.upiId}</p>
      <p className="prof-qr__hint">
        {preview ? "Updates as you type - tap Save to keep it" : "Scan with GPay, PhonePe, Paytm or any UPI app"}
      </p>

      {/* hidden hi-res copy used only for the PNG download */}
      <QRCodeCanvas ref={hiRes} value={uri} size={1024} level="Q" marginSize={2} style={{ display: "none" }} />

      <details className="prof-adv">
        <summary>Fixed amount / note (optional)</summary>
        <div className="prof-adv__body">
          <label className="field-label" htmlFor="qr-amt">Amount (₹)</label>
          <div className="input">
            <input id="qr-amt" inputMode="decimal" placeholder="Leave blank - payer enters" value={amountRaw} onChange={(e) => setAmountRaw(e.target.value)} />
          </div>
          {amountInvalid && <p className="prof-err">Enter a valid amount (max 2 decimals)</p>}
          <label className="field-label field-label--spaced" htmlFor="qr-note">Note</label>
          <div className="input">
            <input id="qr-note" maxLength={50} placeholder="e.g. Invoice INV-1042" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      </details>

      <div className="prof-qr__actions">
        <button type="button" className="btn btn--outline" onClick={copyUpi}>
          <CopyIcon size={18} /> {copied ? "Copied" : "Copy UPI ID"}
        </button>
        <button type="button" className="btn btn--outline" onClick={download}>
          <DownloadIcon size={18} /> Download QR
        </button>
      </div>
    </section>
  );
}

/* ------------------------------ bits ------------------------------ */

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="prof-field">
      <span className="field-label">{label}</span>
      <span className={`input ${error ? "input--error" : ""}`}>{children}</span>
      {error ? <span className="prof-err" role="alert">{error}</span> : hint ? <span className="prof-hint">{hint}</span> : null}
    </label>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="prof-dl__row">
      <dt>{k}</dt>
      <dd>{v || <span className="prof-dl__empty">Not added</span>}</dd>
    </div>
  );
}
