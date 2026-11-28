/**
 * UPI helpers: validation + deep-link (QR payload) builder.
 * Spec: NPCI "UPI Linking Specification" (upi://pay?pa=&pn=&mc=&tn=&am=&cu=).
 */

// VPA: handle@psp  e.g. acme.corp@okhdfcbank, 9876543210@ybl
export const VPA_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9.\-_]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const MCC_REGEX = /^[0-9]{4}$/;
export const PHONE_REGEX = /^[6-9][0-9]{9}$/; // Indian mobile
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidVpa = (v: string) => VPA_REGEX.test(v.trim());

export interface UpiQrInput {
  vpa: string;
  payeeName: string;
  /** 4-digit Merchant Category Code, optional */
  mcc?: string;
  /** Rupees. Omit for a static QR where the payer enters the amount. */
  amount?: number;
  /** Transaction note shown to the payer, optional */
  note?: string;
}

/** Characters that break the query string / are rejected by some PSP apps. */
const clean = (s: string, max: number) =>
  s.replace(/[\r\n\t&=?#%]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Builds the UPI payment URI that goes inside the QR code.
 * - `pa` stays un-encoded (the "@" must stay literal for most apps)
 * - everything else is percent-encoded (spaces → %20, never "+")
 * - `cu` is always INR; `am` is fixed to 2 decimals
 * Never put PAN/GSTIN/phone/email inside the QR - it is readable by anyone who scans.
 */
export function buildUpiUri({ vpa, payeeName, mcc, amount, note }: UpiQrInput): string {
  const parts: string[] = [
    `pa=${vpa.trim().toLowerCase()}`,
    `pn=${encodeURIComponent(clean(payeeName, 99))}`,
  ];
  if (mcc && MCC_REGEX.test(mcc)) parts.push(`mc=${mcc}`);
  if (amount && amount > 0) parts.push(`am=${amount.toFixed(2)}`);
  parts.push("cu=INR");
  const tn = note ? clean(note, 50) : "";
  if (tn) parts.push(`tn=${encodeURIComponent(tn)}`);
  return `upi://pay?${parts.join("&")}`;
}

/** Accepts "1500", "1,500.5"; returns undefined if empty, NaN if invalid. */
export function parseAmount(raw: string): number | undefined {
  const s = raw.replace(/,/g, "").trim();
  if (!s) return undefined;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return NaN;
  return Number(s);
}
