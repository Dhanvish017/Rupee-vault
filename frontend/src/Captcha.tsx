import { useEffect, useRef, useState } from "react";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function makeCode() {
  return Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
}

export default function Captcha({ onChange }: { onChange: (code: string, answer: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [code, setCode] = useState(makeCode);
  const [answer, setAnswer] = useState("");

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#f1f6f4";
    context.fillRect(0, 0, 200, 64);
    for (let index = 0; index < 6; index += 1) {
      context.strokeStyle = `hsl(${Math.random() * 360}, 35%, 65%)`;
      context.beginPath();
      context.moveTo(Math.random() * 200, Math.random() * 64);
      context.lineTo(Math.random() * 200, Math.random() * 64);
      context.stroke();
    }
    [...code].forEach((character, index) => {
      context.save();
      context.translate(22 + index * 34, 43);
      context.rotate((Math.random() - 0.5) * 0.28);
      context.font = "bold 30px sans-serif";
      context.fillStyle = "#0b6c60";
      context.fillText(character, 0, 0);
      context.restore();
    });
    onChange(code, answer);
  }, [code]);

  function refresh() {
    setAnswer("");
    setCode(makeCode());
    onChange("", "");
  }

  return <div className="check-code">
    <span id="captcha-label">Security check</span>
    <div className="captcha-row">
      <canvas ref={canvas} width={200} height={64} aria-label="Captcha image" role="img" />
      <button type="button" className="quiet-button captcha-refresh" onClick={refresh}>New code</button>
    </div>
    <input
      aria-labelledby="captcha-label"
      value={answer}
      onChange={(event) => {
        const next = event.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 5);
        setAnswer(next);
        onChange(code, next);
      }}
      autoComplete="off"
      maxLength={5}
      required
      spellCheck={false}
      placeholder="Enter the 5 characters"
    />
  </div>;
}
