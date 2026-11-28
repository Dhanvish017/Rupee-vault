import { useState } from "react";
import { CheckCircleIcon } from "../../../components/Icons";

export default function EmployeeContactUs() {
  const [submitted, setSubmitted] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSubmitted(true);
  };

  return (
    <div style={{ maxWidth: "700px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "24px" }}>
      <div className="admin-card" style={{ padding: "20px 24px" }}>
        <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
          Contact Support Team
        </h1>
      </div>

      <div className="admin-card" style={{ padding: "24px" }}>
        {submitted ? (
          <div style={{ textAlign: "center", padding: "30px 20px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                background: "#dcfce7",
                color: "#16a34a",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 12px",
              }}
            >
              <CheckCircleIcon size={28} />
            </div>
            <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "#1e1b4b" }}>
              Message Sent Successfully
            </h3>
            <p style={{ fontSize: "13px", color: "#64748b", margin: "6px 0 16px" }}>
              Your ticket has been forwarded to your Organization Admin and Support Desk.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setSubject("");
                setMessage("");
              }}
              className="admin-btn admin-btn--outline"
              style={{ padding: "8px 18px", fontSize: "13px" }}
            >
              Send Another Query
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div>
              <label style={{ fontSize: "13px", fontWeight: 600, color: "#1e1b4b", display: "block", marginBottom: "4px" }}>
                Query Subject
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Need policy extension / Merchant QR verification issue"
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "13.5px",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: "13px", fontWeight: 600, color: "#1e1b4b", display: "block", marginBottom: "4px" }}>
                Detailed Description
              </label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your issue or request in detail..."
                style={{
                  width: "100%",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "13.5px",
                  boxSizing: "border-box",
                  fontFamily: "inherit",
                }}
              />
            </div>

            <button
              type="submit"
              className="admin-btn admin-btn--primary"
              style={{ padding: "10px 18px", fontSize: "13.5px", fontWeight: 600, alignSelf: "flex-start" }}
            >
              Submit Query
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
