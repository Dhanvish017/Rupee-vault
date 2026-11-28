import { useState, type FormEvent } from "react";
import { CloseIcon, ScanIcon } from "./Icons";
import { isValidVpa } from "../lib/upi";
import type { PaymentRequest } from "../lib/ledger";
import { rupeesToPaise } from "../screens/services/shared";

interface Props {
  onClose: () => void;
  onPay: (request: PaymentRequest) => void;
}

/** Demo vendors are fake. They must never be presented to production users as real payees. */
const DEMO_MODE = import.meta.env.DEV || ["true", "1", "yes"].includes(String(import.meta.env.VITE_DEMO_MODE ?? "").toLowerCase());
const PRESET_VENDORS = [
  { name: "Pantry & Cafeteria Supplies", vpa: "pantry.vendor@okhdfcbank", amount: "450", note: "Daily tea and snacks" },
  { name: "Apex Courier Express", vpa: "apexcourier@ybl", amount: "1250", note: "Urgent client documents dispatch" },
  { name: "City Office Stationers", vpa: "citystationers@icici", amount: "890", note: "Printer paper and ink cartridges" },
];

export default function QrScanModal({ onClose, onPay }: Props) {
  const [vpa, setVpa] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanVpa = vpa.trim().toLowerCase();
    const cleanName = name.trim() || "UPI Merchant";
    const paise = rupeesToPaise(amount);

    if (!cleanVpa) {
      setError("Enter a UPI ID (e.g. merchant@okhdfcbank).");
      return;
    }
    if (!isValidVpa(cleanVpa)) {
      setError("Enter a valid UPI ID (handle@bank).");
      return;
    }
    if (!Number.isFinite(paise) || paise < 100) {
      setError("Enter a valid amount of at least ₹1.");
      return;
    }

    const request: PaymentRequest = {
      serviceId: "scan_qr",
      serviceLabel: "Scan & Pay",
      payeeName: cleanName,
      payeeMark: cleanName.slice(0, 2).toUpperCase(),
      title: note.trim() || `UPI Payment to ${cleanName}`,
      lines: [{ label: note.trim() || "UPI Merchant Transfer", paise }],
      totalPaise: paise,
      rail: "UPI / QR",
      meta: [
        { label: "Payee UPI VPA", value: cleanVpa },
        { label: "Payee Name", value: cleanName },
        { label: "Payment Type", value: "Instant Merchant Payment" },
      ],
      ref: `qr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };

    onPay(request);
  };

  const applyPreset = (preset: typeof PRESET_VENDORS[number]) => {
    setName(preset.name);
    setVpa(preset.vpa);
    setAmount(preset.amount);
    setNote(preset.note);
    setError(null);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="scan-title" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-sheet__header">
          <div className="modal-sheet__title-row">
            <ScanIcon size={24} />
            <h2 id="scan-title" className="modal-sheet__title">Scan & Pay via UPI</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon size={20} />
          </button>
        </div>

        {/* Viewfinder Graphic */}
        <div className="qr-viewfinder">
          <div className="qr-viewfinder__corner qr-viewfinder__corner--tl" />
          <div className="qr-viewfinder__corner qr-viewfinder__corner--tr" />
          <div className="qr-viewfinder__corner qr-viewfinder__corner--bl" />
          <div className="qr-viewfinder__corner qr-viewfinder__corner--br" />
          <div className="qr-viewfinder__laser" />
          <p className="qr-viewfinder__label">Point camera at any UPI QR code or enter details below</p>
        </div>

        <form onSubmit={handleSubmit} className="qr-form" noValidate>
          <div className="qr-field">
            <label className="field-label" htmlFor="qr-vpa">UPI ID / VPA</label>
            <input
              id="qr-vpa"
              type="text"
              placeholder="e.g. merchant@okaxis, store@upi"
              value={vpa}
              onChange={(e) => { setVpa(e.target.value); setError(null); }}
              className="input-text"
              autoFocus
            />
          </div>

          <div className="qr-row">
            <div className="qr-field qr-field--flex2">
              <label className="field-label" htmlFor="qr-name">Payee Name</label>
              <input
                id="qr-name"
                type="text"
                placeholder="Merchant or Vendor name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-text"
              />
            </div>

            <div className="qr-field qr-field--flex1">
              <label className="field-label" htmlFor="qr-amount">Amount (₹)</label>
              <input
                id="qr-amount"
                type="number"
                min="1"
                step="any"
                placeholder="₹ Amount"
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setError(null); }}
                className="input-text"
              />
            </div>
          </div>

          <div className="qr-field">
            <label className="field-label" htmlFor="qr-note">Note / Purpose (Optional)</label>
            <input
              id="qr-note"
              type="text"
              placeholder="e.g. Office supplies invoice"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-text"
            />
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}

          {/* Fake demo vendors: development / explicit demo flag only. */}
          {DEMO_MODE && (
            <div className="qr-presets">
              <span className="qr-presets__label">Demo-only sample vendors (not real payees):</span>
              <div className="qr-presets__list">
                {PRESET_VENDORS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    className="chip chip--btn"
                    onClick={() => applyPreset(p)}
                  >
                    {p.name.split(" ")[0]} · ₹{p.amount}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="qr-actions">
            <button type="button" className="btn btn--outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary">
              Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
