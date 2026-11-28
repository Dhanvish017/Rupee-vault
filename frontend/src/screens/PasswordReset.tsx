import { useState, type FormEvent } from "react";
import StatusBar from "../components/StatusBar";
import { ChevronLeftIcon, EmailIllustration } from "../components/Icons";

interface PasswordResetProps {
  email: string;
  onBack: () => void;
  onRequest: (email: string) => Promise<{ message: string }>;
  onReset: (email: string, code: string, password: string) => Promise<{ message: string }>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PasswordReset({ email: initialEmail, onBack, onRequest, onReset }: PasswordResetProps) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [requested, setRequested] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const requestCode = async () => {
    if (!EMAIL_RE.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onRequest(email);
      setRequested(true);
      setMessage(result.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit reset code.");
      return;
    }
    if (password.length < 12 || password.length > 128) {
      setError("Password must be 12 to 128 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onReset(email, code, password);
      setMessage(result.message);
      setComplete(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen screen--verify">
      <StatusBar />
      <button type="button" className="back-btn" onClick={onBack} aria-label="Go back">
        <ChevronLeftIcon size={22} />
      </button>
      <div className="verify password-reset">
        <EmailIllustration />
        <h1 className="verify__title">{complete ? "Password updated" : "Reset your password"}</h1>
        <p className="verify__sub">
          {complete ? "You can now sign in with your new password." : "We’ll email you a one-time reset code."}
        </p>
        {!complete && (
          <div className="password-reset__form">
            <label className="field-label" htmlFor="reset-email">Email address</label>
            <div className="input input--plain">
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
              />
            </div>
            {!requested ? (
              <button type="button" className="btn btn--primary" onClick={() => void requestCode()} disabled={busy}>
                {busy ? "Please wait…" : "Send reset code"}
              </button>
            ) : (
              <form onSubmit={submitReset} noValidate>
                <p className="password-reset__message" role="status">{message}</p>
                <label className="field-label field-label--spaced" htmlFor="reset-code">6-digit reset code</label>
                <div className="input input--plain">
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    disabled={busy}
                  />
                </div>
                <label className="field-label field-label--spaced" htmlFor="reset-password">New password</label>
                <div className="input input--plain">
                  <input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={busy}
                  />
                </div>
                <button type="submit" className="btn btn--primary" disabled={busy}>
                  {busy ? "Please wait…" : "Update password"}
                </button>
                <button type="button" className="resend" onClick={() => void requestCode()} disabled={busy}>
                  Send a new reset code
                </button>
              </form>
            )}
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {complete && <p className="password-reset__message" role="status">{message}</p>}
        <button type="button" className="btn btn--outline password-reset__back" onClick={onBack}>
          Back to sign in
        </button>
      </div>
      <div className="wave-bottom wave-bottom--purple" aria-hidden="true" />
    </div>
  );
}
