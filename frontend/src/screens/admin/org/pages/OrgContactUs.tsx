import { useState } from "react";
import { submitOrgSupportTicket } from "../../../../lib/orgadmin";

export default function OrgContactUs() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState("Enterprise Account & RM");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await submitOrgSupportTicket({
        subject: `[Contact Form] ${subject} (from ${name})`,
        category,
        priority: "high",
        message: `Name: ${name}\nEmail: ${email}\nCategory: ${category}\n\nMessage:\n${message}`,
      });
      setFeedback({
        type: "success",
        text: `Thank you! Your message has been logged as Ticket #${res.ticketNumber}. Your Dedicated Relationship Manager will contact you within 2 hours.`,
      });
      setName("");
      setEmail("");
      setSubject("");
      setMessage("");
    } catch (err) {
      setFeedback({ type: "error", text: (err as Error).message || "Failed to deliver message." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="org-contact">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Contact Rupee Vault Enterprise Desk</h1>
          <p style={{ color: "var(--admin-text-muted, #64748b)", margin: "0.25rem 0 0" }}>
            Reach your dedicated enterprise relationship team, priority technical architects, and regulatory compliance desk.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            padding: "1rem 1.25rem",
            borderRadius: "8px",
            marginBottom: "1.5rem",
            fontSize: "0.9rem",
            backgroundColor: feedback.type === "success" ? "#ecfdf5" : "#fef2f2",
            color: feedback.type === "success" ? "#065f46" : "#991b1b",
            border: `1px solid ${feedback.type === "success" ? "#a7f3d0" : "#fecaca"}`,
          }}
        >
          {feedback.text}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1.5rem", alignItems: "start" }}>
        {/* Contact Info Cards */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="admin-card">
            <h3 style={{ margin: "0 0 1rem", fontSize: "1.05rem" }}>Official Contact Channels</h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div style={{ display: "flex", gap: "0.85rem", alignItems: "flex-start" }}>
                <span style={{ fontSize: "1.5rem" }}>👔</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Dedicated Relationship Manager</div>
                  <div style={{ fontSize: "0.85rem", color: "#64748b" }}>Vikramaditya Roy (VP Enterprise Accounts)</div>
                  <div style={{ fontSize: "0.85rem", color: "var(--admin-primary, #51449d)", fontWeight: 500 }}>
                    direct.rm@rupeevault.in | +91 (011) 4920-8801
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.85rem", alignItems: "flex-start" }}>
                <span style={{ fontSize: "1.5rem" }}>📞</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>24x7 Priority Enterprise Hotline</div>
                  <div style={{ fontSize: "0.85rem", color: "#64748b" }}>Dedicated toll-free for Organization & Finance Admins</div>
                  <div style={{ fontSize: "0.85rem", color: "#10b981", fontWeight: 600 }}>1800-200-VAULT (Toll Free)</div>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.85rem", alignItems: "flex-start" }}>
                <span style={{ fontSize: "1.5rem" }}>📧</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Enterprise Support & Invoicing</div>
                  <div style={{ fontSize: "0.85rem", color: "#64748b" }}>Corporate billing, plan expansions, and compliance</div>
                  <div style={{ fontSize: "0.85rem", color: "var(--admin-primary, #51449d)", fontWeight: 500 }}>
                    enterprise-care@rupeevault.in
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.85rem", alignItems: "flex-start" }}>
                <span style={{ fontSize: "1.5rem" }}>🏢</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Headquarters</div>
                  <div style={{ fontSize: "0.85rem", color: "#64748b", lineHeight: 1.45 }}>
                    Rupee Vault Financial Technologies Ltd.<br />
                    Tower B, 14th Floor, Cyber City, DLF Phase 2,<br />
                    Gurugram, Haryana - 122002, India
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div
            className="admin-card"
            style={{
              background: "linear-gradient(135deg, #452267 0%, #51449d 100%)",
              color: "#fff",
            }}
          >
            <h4 style={{ margin: "0 0 0.5rem", fontSize: "1rem", color: "#fff" }}>Enterprise SLA Guarantee</h4>
            <p style={{ fontSize: "0.85rem", opacity: 0.9, lineHeight: 1.45, margin: 0 }}>
              Under your Enterprise Tier agreement, all critical tickets receive first-response within 15 minutes and direct engineering escalation within 1 hour.
            </p>
          </div>
        </div>

        {/* Contact Form */}
        <div className="admin-card">
          <h3 style={{ margin: "0 0 1rem", fontSize: "1.05rem" }}>Send Direct Message</h3>
          <form onSubmit={handleSubmit}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
              <div>
                <label className="admin-field-label">Your Name *</label>
                <input
                  type="text"
                  className="admin-input"
                  placeholder="e.g. Saisree"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="admin-field-label">Business Email *</label>
                <input
                  type="email"
                  className="admin-input"
                  placeholder="admin@yourcompany.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label className="admin-field-label">Department / Inquiry Category</label>
              <select
                className="admin-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="Enterprise Account & RM">Enterprise Account & Dedicated RM</option>
                <option value="Treasury & Wallet Limit Increase">Treasury & Wallet Limit Increase</option>
                <option value="Corporate Budget Policy Workflow">Corporate Budget Policy Workflow</option>
                <option value="Custom Merchant Category (MCC) Code">Custom Merchant Category (MCC) Code</option>
                <option value="Custom ERP & Accounting Integration">Custom ERP & Accounting Integration</option>
                <option value="Statutory & Tax Audit Assistance">Statutory & Tax Audit Assistance</option>
              </select>
            </div>

            <div style={{ marginBottom: "1rem" }}>
              <label className="admin-field-label">Subject *</label>
              <input
                type="text"
                className="admin-input"
                placeholder="Brief subject of your message..."
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </div>

            <div style={{ marginBottom: "1.25rem" }}>
              <label className="admin-field-label">Message Details *</label>
              <textarea
                className="admin-input"
                rows={5}
                placeholder="Detail your inquiry, company requirements, or technical query..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="admin-btn admin-btn--primary"
              disabled={submitting}
              style={{ width: "100%" }}
            >
              {submitting ? "Sending..." : "Submit Inquiry to Enterprise Team"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
