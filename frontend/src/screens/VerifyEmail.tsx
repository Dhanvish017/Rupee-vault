import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import StatusBar from "../components/StatusBar";
import { ChevronLeftIcon, EmailIllustration } from "../components/Icons";

interface VerifyEmailProps {
  email: string;
  onBack: () => void;
  onVerified: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
}

const CODE_LENGTH = 6;
const RESEND_SECONDS = 30;

const formatTimer = (s: number) => `00:${String(s).padStart(2, "0")}`;

export default function VerifyEmail({ email, onBack, onVerified, onResend }: VerifyEmailProps) {
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(""));
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    inputs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (seconds <= 0) return;
    const id = window.setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [seconds]);

  const setDigitAt = (index: number, value: string) =>
    setDigits((prev) => prev.map((d, i) => (i === index ? value : d)));

  const handleChange = (index: number, raw: string) => {
    const value = raw.replace(/\D/g, "").slice(-1);
    setDigitAt(index, value);
    if (value && index < CODE_LENGTH - 1) inputs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < CODE_LENGTH - 1) {
      inputs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, CODE_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    setDigits(Array.from({ length: CODE_LENGTH }, (_, i) => pasted[i] ?? ""));
    inputs.current[Math.min(pasted.length, CODE_LENGTH - 1)]?.focus();
  };

  const resend = async () => {
    if (seconds > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onResend();
      setDigits(Array(CODE_LENGTH).fill(""));
      setSeconds(RESEND_SECONDS);
      inputs.current[0]?.focus();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!complete || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onVerified(digits.join(""));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const complete = digits.every(Boolean);

  return (
    <div className="screen screen--verify">
      <StatusBar />

      <button type="button" className="back-btn" onClick={onBack} aria-label="Go back">
        <ChevronLeftIcon size={22} />
      </button>

      <div className="verify">
        <EmailIllustration />
        <h1 className="verify__title">Verify Your Email</h1>
        <p className="verify__sub">Enter the 6-digit code sent to</p>
        <p className="verify__email">{email}</p>

        <div className="otp" onPaste={handlePaste}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                inputs.current[i] = el;
              }}
              className={`otp__box ${d ? "otp__box--filled" : ""}`}
              type="text"
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={1}
              value={d}
              aria-label={`Digit ${i + 1}`}
              onChange={(e) => handleChange(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              onFocus={(e) => e.target.select()}
            />
          ))}
        </div>

        <button type="button" className="resend" onClick={() => void resend()} disabled={seconds > 0 || busy}>
          {seconds > 0 ? `Resend Code (${formatTimer(seconds)})` : "Resend Code"}
        </button>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button
          type="button"
          className="btn btn--primary verify__btn"
          disabled={!complete || busy}
          onClick={() => void verify()}
        >
          {busy ? "Please wait…" : "Verify"}
        </button>

        <p className="verify__note">
          Keep your account secure.
          <br />
          Never share this code with anyone.
        </p>
      </div>

      <div className="wave-bottom wave-bottom--purple" aria-hidden="true" />
    </div>
  );
}
