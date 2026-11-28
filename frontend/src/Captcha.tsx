import { useCallback, useEffect, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL ?? "/api";

type Challenge = { captcha_id: string; image_png: string };

/**
 * Server-issued picture check. The answer never leaves the server, and each
 * challenge can be used once. The parent receives the challenge id together
 * with the typed answer so the login request can be verified server-side.
 */
export default function Captcha({ onChange }: { onChange: (challengeId: string, answer: string) => void }) {
  const [challengeId, setChallengeId] = useState("");
  const [image, setImage] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const load = useCallback(async () => {
    setAnswer("");
    setChallengeId("");
    setImage("");
    setError("");
    onChangeRef.current("", "");
    try {
      const response = await fetch(`${API}/auth/captcha`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("captcha request failed");
      const data = await response.json() as Challenge;
      if (!data.captcha_id || !data.image_png) throw new Error("captcha response missing fields");
      setChallengeId(data.captcha_id);
      setImage(`data:image/png;base64,${data.image_png}`);
    } catch {
      setError("Could not load the security check. Check the API connection and try again.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updateAnswer(value: string) {
    const next = value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 5);
    setAnswer(next);
    onChangeRef.current(challengeId, next);
  }

  return <div className="check-code">
    <span id="captcha-label">Security check</span>
    <div className="captcha-row">
      {image
        ? <img src={image} width={200} height={64} alt="Captcha challenge" />
        : <span className="captcha-placeholder" role="img" aria-label="Captcha loading">{error ? "Unavailable" : "Loading…"}</span>}
      <button type="button" className="quiet-button captcha-refresh" onClick={() => void load()}>New code</button>
    </div>
    <input
      aria-labelledby="captcha-label"
      value={answer}
      onChange={(event) => updateAnswer(event.target.value)}
      autoComplete="off"
      maxLength={5}
      required
      spellCheck={false}
      disabled={!challengeId}
      placeholder="Enter the 5 characters"
    />
    {error && <small className="role-muted" role="alert">{error}</small>}
  </div>;
}
