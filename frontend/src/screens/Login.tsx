import { useCallback, useEffect, useState, type FormEvent } from "react";
import StatusBar from "../components/StatusBar";
import {
  ArrowRightIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  MailIcon,
  RefreshIcon,
  ShieldLogo,
} from "../components/Icons";
import { fetchCaptcha } from "../lib/auth";

interface LoginProps {
  onLogin: (email: string, password: string, captchaId: string, captchaAnswer: string) => Promise<void>;
  onForgotPassword: (email: string) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login({ onLogin, onForgotPassword }: LoginProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState<{ id: string; image: string } | null>(null);
  const [captchaInput, setCaptchaInput] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** CAPTCHA is issued and validated by FastAPI; the browser never generates or checks it. */
  const refreshCaptcha = useCallback(async () => {
    setCaptchaInput("");
    try {
      const next = await fetchCaptcha();
      setChallenge({ id: next.captcha_id, image: next.image_png });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refreshCaptcha();
  }, [refreshCaptcha]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return; // Enter held down must not start a second login attempt
    if (!EMAIL_RE.test(email)) return setError("Enter a valid corporate email ID.");
    if (password.length < 12) return setError("Password must be at least 12 characters.");
    if (!challenge) return setError("CAPTCHA is still loading. Please wait.");
    if (!captchaInput.trim()) return setError("Enter the CAPTCHA shown above.");
    if (!agreed) return setError("Please accept the Terms & Conditions.");
    setError(null);
    setBusy(true);
    const used = challenge;
    const answer = captchaInput.trim();
    setBusy(true);
    try {
      // Send the challenge the user can actually see. Rotating it before the
      // request adds an extra round trip and makes the picture blink on Enter;
      // the backend consumes it, so a fresh one is needed only on failure.
      await onLogin(email, password, used.id, answer);
    } catch (e) {
      setError((e as Error).message);
      await refreshCaptcha();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen screen--login">
      <div className="wave-top" aria-hidden="true" />
      <StatusBar />

      <form className="login" onSubmit={handleSubmit} noValidate>
        <div className="login__brand">
          <ShieldLogo />
          <h1 className="login__title">Rupee Vault</h1>
          <p className="login__tagline">Secure. Simple. Corporate.</p>
        </div>

        <label className="field-label" htmlFor="email">
          Corporate email ID
        </label>
        <div className="input">
          <MailIcon size={18} className="input__icon" />
          <input
            id="email"
            type="email"
            autoComplete="username"
            placeholder="Corporate Email ID"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <label className="field-label field-label--spaced" htmlFor="password">
          Password
        </label>
        <div className="input">
          <LockIcon size={18} className="input__icon" />
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="input__action"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((s) => !s)}
          >
            {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
          </button>
        </div>

        <button type="button" className="login__forgot" onClick={() => onForgotPassword(email)}>
          Forgot password?
        </button>

        <div className="captcha">
          {challenge ? (
            <img
              className="captcha__code"
              src={`data:image/png;base64,${challenge.image}`}
              alt="CAPTCHA challenge"
              aria-label="CAPTCHA challenge"
            />
          ) : (
            <span className="captcha__code" aria-hidden="true">Loading…</span>
          )}
          <button
            type="button"
            className="captcha__refresh"
            onClick={() => void refreshCaptcha()}
            aria-label="Refresh CAPTCHA"
          >
            <RefreshIcon size={18} />
          </button>
        </div>
        <div className="input input--plain">
          <input
            type="text"
            placeholder="Enter CAPTCHA"
            autoComplete="off"
            value={captchaInput}
            onChange={(e) => setCaptchaInput(e.target.value)}
          />
        </div>

        <label className="terms">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span className="terms__box" aria-hidden="true">
            {agreed && <CheckIcon size={12} strokeWidth={3} />}
          </span>
          <span>I agree to the Terms &amp; Conditions</span>
        </label>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Please wait…" : "Sign in"} <ArrowRightIcon size={20} />
        </button>

        <p className="powered">
          Organizations are created by a super admin. Powered by <strong>Rupee Vault</strong>
        </p>
      </form>

      <div className="wave-bottom" aria-hidden="true" />
    </div>
  );
}
