import { useState, type ReactNode } from "react";
import StatusBar from "../../components/StatusBar";
import { CheckIcon, ChevronLeftIcon, CloseIcon, HamburgerMenuIcon } from "../../components/Icons";
import { fmtDate, inr } from "../../data/subscriptions";
import {
  approvePayment,
  rejectPayment,
  type PaymentRecord,
} from "../../lib/ledger";

/** Purple header used by every service screen (same look as Software Subscriptions). */
export function ServiceHeader({
  title,
  sub,
  onBack,
  children,
  className = "",
}: {
  title: string;
  sub?: string;
  onBack: () => void;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`cat-header feature-header ${className}`}>
      <StatusBar light />
      <div className="cat-header__inner">
        <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
          <ChevronLeftIcon size={22} />
        </button>
        <div style={{ flex: 1 }}>
          <h1 className="cat-title">{title}</h1>
          {sub && <p className="subs-head-sub">{sub}</p>}
        </div>
        <button
          type="button"
          className="rv-header-hamburger"
          onClick={() => window.dispatchEvent(new CustomEvent("rv:open-sidebar"))}
          aria-label="Open Navigation Menu"
        >
          <HamburgerMenuIcon size={22} />
        </button>
      </div>
      {children}
    </header>
  );
}

export const STATUS_LABEL: Record<PaymentRecord["status"], string> = {
  waiting_approval: "Waiting for approval",
  approved: "Approved — payment pending",
  success: "Paid",
  failed: "Failed",
  rejected: "Rejected",
  pending_confirmation: "Confirmation pending",
  mismatch: "Needs review",
  refunded: "Refunded",
  legacy_unverified: "Imported — unverified",
};

/** Created > Waiting for approval > Approved > Sent to bank > Success / Failed  (Section 4). */
export function timeline(p: PaymentRecord) {
  type S = "done" | "current" | "fail" | "todo";
  if (p.status === "legacy_unverified") {
    return [
      { label: "Imported from browser storage", state: "done" as const },
      { label: "Not verified with Razorpay", state: "current" as const },
    ];
  }
  const steps: { label: string; state: S }[] = [{ label: "Created", state: "done" }];
  if (p.approvalNeeded) {
    steps.push({
      label: "Waiting for approval",
      state: p.status === "waiting_approval" ? "current" : p.status === "rejected" ? "fail" : "done",
    });
    steps.push({
      label: "Approved",
      state: p.status === "approved" || p.status === "success" || p.status === "failed" ||
        p.status === "pending_confirmation" || p.status === "mismatch" || p.status === "refunded" ? "done" : "todo",
    });
  }
  const settled = p.status === "success" || p.status === "failed" || p.status === "refunded";
  const sent: S = p.status === "pending_confirmation" ? "current" : settled || p.status === "mismatch" ? "done" : "todo";
  steps.push({ label: "Paid via Razorpay", state: sent });
  const finalLabel = p.status === "failed" ? "Failed"
    : p.status === "pending_confirmation" ? "Confirmation pending"
      : p.status === "mismatch" ? "Needs review"
        : p.status === "refunded" ? "Refunded"
          : "Success";
  const finalState: S = p.status === "success" || p.status === "refunded" ? "done"
    : p.status === "failed" || p.status === "mismatch" ? "fail"
      : p.status === "pending_confirmation" ? "current"
        : "todo";
  steps.push({ label: finalLabel, state: finalState });
  return steps;
}

export function Timeline({ p }: { p: PaymentRecord }) {
  return (
    <ol className="tl" aria-label="Payment status">
      {timeline(p).map((s) => (
        <li key={s.label} className={`tl__step tl__step--${s.state}`}>
          <span className="tl__dot" aria-hidden="true">
            {s.state === "done" && <CheckIcon size={11} strokeWidth={3} />}
            {s.state === "fail" && <CloseIcon size={11} strokeWidth={3} />}
          </span>
          <span className="tl__label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Approval decisions and payment authorization are enforced by the server. */
export function PendingApprovals({
  payments,
  onChanged,
}: {
  payments: PaymentRecord[];
  onChanged?: (payment: PaymentRecord) => void;
}) {
  const waiting = payments.filter((p) => p.status === "waiting_approval");
  const approved = payments.filter((p) => p.status === "approved");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (waiting.length === 0 && approved.length === 0) return null;
  const approve = async (payment: PaymentRecord) => {
    setBusyId(payment.id);
    setError(null);
    try {
      const updated = await approvePayment(payment.id, payment);
      if (updated) onChanged?.(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };
  const reject = async (payment: PaymentRecord) => {
    setBusyId(payment.id);
    setError(null);
    try {
      onChanged?.(await rejectPayment(payment.id, payment));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };
  return (
    <>
      {waiting.length > 0 && <section aria-label="Waiting for approval">
        <h2 className="subs-h">Waiting for approval</h2>
        <ul className="subs-list">
          {waiting.map((p) => (
          <li key={p.id} className="appr">
            <div className="appr__top">
              <span className="mark">{p.payeeMark}</span>
              <div className="subs-active__text">
                <p className="subs-row__name">{p.payeeName}</p>
                <p className="subs-row__sub">{p.title} · {p.serviceLabel}</p>
              </div>
              <strong>{inr(p.totalPaise)}</strong>
            </div>
            <div className="appr__actions">
              <button type="button" className="btn btn--outline" disabled={busyId === p.id} onClick={() => void reject(p)}>Reject</button>
              <button type="button" className="btn btn--primary" disabled={busyId === p.id} onClick={() => void approve(p)}>
                {busyId === p.id ? "Processing…" : "Approve & pay"}
              </button>
            </div>
          </li>
          ))}
        </ul>
        <p className="subs-note">The server checks company approval rules and requires a different user from the maker.</p>
      </section>}
      {approved.length > 0 && <section aria-label="Approved payments awaiting payment">
        <h2 className="subs-h">Approved — payment pending</h2>
        <ul className="subs-list">
          {approved.map((p) => (
            <li key={p.id} className="appr">
              <div className="appr__top">
                <span className="mark">{p.payeeMark}</span>
                <div className="subs-active__text">
                  <p className="subs-row__name">{p.payeeName}</p>
                  <p className="subs-row__sub">{p.title} · {p.serviceLabel}</p>
                </div>
                <strong>{inr(p.totalPaise)}</strong>
              </div>
              <div className="appr__actions">
                <button type="button" className="btn btn--primary" disabled={busyId === p.id} onClick={() => void approve(p)}>
                  {busyId === p.id ? "Processing…" : "Pay now"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </>
  );
}

export function RecentPayments({ payments, title = "Recent payments" }: { payments: PaymentRecord[]; title?: string }) {
  const rows = payments.filter((p) => p.status !== "waiting_approval").slice(0, 6);
  if (rows.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="subs-h">{title}</h2>
      <ul className="subs-list">
        {rows.map((p) => (
          <li key={p.id} className="subs-active">
            <span className="mark">{p.payeeMark}</span>
            <div className="subs-active__text">
              <p className="subs-row__name">{p.payeeName}</p>
              <p className="subs-row__sub">{p.title} · {fmtDate(p.updatedAt)}</p>
            </div>
            <div className="recent__right">
              <strong>{inr(p.totalPaise)}</strong>
              <span className={`pill pill--${p.status}`}>{STATUS_LABEL[p.status]}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Labelled text input in the app's existing input style. */
export function Field({
  label, value, onChange, placeholder, error, hint, inputMode, prefix, maxLength, upper,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: string | null;
  hint?: string;
  inputMode?: "text" | "numeric" | "decimal";
  prefix?: string;
  maxLength?: number;
  upper?: boolean;
}) {
  return (
    <label className="prof-field">
      <span className="field-label">{label}</span>
      <span className={`input ${error ? "input--error" : ""}`}>
        {prefix && <span className="input__prefix">{prefix}</span>}
        <input
          value={value}
          inputMode={inputMode}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={!!error}
          onChange={(e) => onChange(upper ? e.target.value.toUpperCase() : e.target.value)}
        />
      </span>
      {error ? <span className="prof-err">{error}</span> : hint ? <span className="prof-hint">{hint}</span> : null}
    </label>
  );
}

/** Native select in the same look as Field. */
export function SelectField({
  label, value, onChange, options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="prof-field">
      <span className="field-label">{label}</span>
      <span className="input">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </span>
    </label>
  );
}

/** Whole-rupees string -> paise. NaN when invalid. */
export function rupeesToPaise(raw: string): number {
  const s = raw.replace(/,/g, "").trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
}

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const monthName = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};
