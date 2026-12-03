import { useState, useEffect } from "react";
import {
  fetchOrgSupportTickets,
  submitOrgSupportTicket,
  type OrgSupportTicket,
} from "../../../../lib/orgadmin";

export default function OrgSupport() {
  const [tickets, setTickets] = useState<OrgSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("Corporate Budget Policy");
  const [priority, setPriority] = useState("normal");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Accordion active index
  const [activeFaq, setActiveFaq] = useState<number | null>(0);

  const loadTickets = async () => {
    try {
      setLoading(true);
      const res = await fetchOrgSupportTickets();
      setTickets(res.tickets || []);
    } catch {
      // Ignore or empty
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTickets();
  }, []);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);
      const res = await submitOrgSupportTicket({
        subject,
        category,
        priority,
        message,
      });
      setFeedback({ type: "success", text: `Ticket ${res.ticketNumber} created successfully. Our team will respond shortly.` });
      setSubject("");
      setMessage("");
      await loadTickets();
      setTimeout(() => {
        setShowModal(false);
        setFeedback(null);
      }, 2000);
    } catch (err) {
      setFeedback({ type: "error", text: (err as Error).message || "Failed to submit ticket." });
    } finally {
      setSubmitting(false);
    }
  };

  const FAQS = [
    {
      q: "How does the Maker-Checker Corporate Budget approval workflow operate?",
      a: "As Organization Admin, you are the Maker who designs the budget policy (selecting employees, permitted MCC merchant codes, per-employee allowances, and validity dates). When you submit the policy, its status becomes PENDING_FINANCE_APPROVAL. Only users in your Finance Team with the APPROVE_CORPORATE_BUDGET permission can review and approve it. Once approved, the backend automatically debits the company treasury, logs a double-entry ledger entry, and credits the allowances to the designated employees.",
    },
    {
      q: "Why can't Organization Admin directly approve policies or allocate money?",
      a: "This dual-control requirement is a core compliance and financial safety standard of Rupee Vault. It guarantees separation of duties: administrative provisioning is separated from financial treasury disbursement, eliminating unilateral misappropriation or unverified budget leaks.",
    },
    {
      q: "How do employees spend their allocated corporate allowance?",
      a: "Employees log into their Employee Dashboard using the credentials you provide. When they transact with authorized merchant codes (MCCs) or submit business expense invoices, the amount is deducted against their approved allowance ledger.",
    },
    {
      q: "What happens if a policy expires before the funds are utilized?",
      a: "Unspent allowances associated with an expired corporate budget policy are automatically returned and credited back to the company's available treasury balance via a reversal ledger transaction.",
    },
    {
      q: "How do I add or manage Merchant Category Codes (MCCs)?",
      a: "Navigate to the 'Vendors' tab in your sidebar. You can view all registered merchant codes and add custom merchant partner profiles with their respective 4-digit MCC identifiers.",
    },
  ];

  return (
    <div className="org-support">
      <div className="admin-overview__header" style={{ marginBottom: "1.5rem" }}>
        <div>
          <h1>Corporate Support & Knowledge Center</h1>
          <p style={{ color: "var(--admin-text-muted, #64748b)", margin: "0.25rem 0 0" }}>
            Access enterprise documentation, review operational guides, and submit technical or financial support tickets.
          </p>
        </div>
        <div>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => setShowModal(true)}
          >
            🎫 Open Support Ticket
          </button>
        </div>
      </div>

      {/* Quick Help Guides */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1.25rem", marginBottom: "1.5rem" }}>
        <div className="admin-card" style={{ borderLeft: "4px solid var(--admin-primary, #51449d)" }}>
          <div style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>📖</div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>Maker-Checker Guide</h3>
          <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0, lineHeight: 1.45 }}>
            Learn how to draft 4-step corporate policies and hand off approval to designated Finance Approvers.
          </p>
        </div>

        <div className="admin-card" style={{ borderLeft: "4px solid #10b981" }}>
          <div style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>👛</div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>Treasury & Wallets</h3>
          <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0, lineHeight: 1.45 }}>
            Understand the distinction between Available Treasury, Reserved Funds, and Allocated Employee Balances.
          </p>
        </div>

        <div className="admin-card" style={{ borderLeft: "4px solid #f59e0b" }}>
          <div style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>🏪</div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>MCC Merchant Tagging</h3>
          <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0, lineHeight: 1.45 }}>
            How to restrict voucher redemption strictly to verified travel, lodging, catering, or utility merchant codes.
          </p>
        </div>
      </div>

      {/* FAQs Accordion */}
      <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
        <h3 style={{ margin: "0 0 1rem", fontSize: "1.1rem" }}>Frequently Asked Questions</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {FAQS.map((faq, idx) => {
            const isOpen = activeFaq === idx;
            return (
              <div
                key={idx}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  overflow: "hidden",
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveFaq(isOpen ? null : idx)}
                  style={{
                    width: "100%",
                    padding: "0.85rem 1rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    backgroundColor: isOpen ? "#f8fafc" : "#fff",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    fontWeight: 600,
                    fontSize: "0.9rem",
                    color: "#1e293b",
                  }}
                >
                  <span>{faq.q}</span>
                  <span style={{ fontSize: "1.1rem", color: "#64748b" }}>{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: "0.85rem 1rem", backgroundColor: "#f8fafc", borderTop: "1px solid #f1f5f9", fontSize: "0.85rem", color: "#475569", lineHeight: 1.5 }}>
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Support Tickets History */}
      <div className="admin-card">
        <h3 style={{ margin: "0 0 1rem", fontSize: "1.1rem" }}>Your Organization's Support Tickets</h3>
        {loading ? (
          <p style={{ color: "#64748b" }}>Loading tickets...</p>
        ) : tickets.length === 0 ? (
          <p style={{ color: "#64748b", margin: 0, fontSize: "0.9rem" }}>
            No support tickets on record. Click "Open Support Ticket" if you need technical, billing, or compliance assistance.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table admin-table-responsive" style={{ margin: 0, width: "100%" }}>
              <thead>
                <tr>
                  <th>Ticket #</th>
                  <th>Subject &amp; Resolution</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td data-label="Ticket #" style={{ fontWeight: 600 }}>{t.ticket_number}</td>
                    <td data-label="Subject & Resolution">
                      <div style={{ fontWeight: 600, color: "#0f172a" }}>{t.subject}</div>
                      {t.resolution_note && (
                        <div
                          style={{
                            marginTop: "0.25rem",
                            fontSize: "0.78rem",
                            color: t.status === "resolved" ? "#047857" : "#475569",
                          }}
                        >
                          <strong>{t.status === "resolved" ? "Resolution:" : "Update:"}</strong>{" "}
                          {t.resolution_note}
                        </div>
                      )}
                    </td>
                    <td data-label="Category">{t.category}</td>
                    <td data-label="Priority" style={{ textTransform: "capitalize" }}>{t.priority}</td>
                    <td data-label="Status">
                      <span
                        style={{
                          padding: "0.2rem 0.6rem",
                          borderRadius: "4px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          backgroundColor: t.status === "resolved" ? "#ecfdf5" : t.status === "in_progress" ? "#eff6ff" : "#fffbeb",
                          color: t.status === "resolved" ? "#059669" : t.status === "in_progress" ? "#2563eb" : "#b45309",
                        }}
                      >
                        {(t.status || "OPEN").replace(/_/g, " ").toUpperCase()}
                      </span>
                    </td>
                    <td data-label="Submitted">{new Date(t.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {showModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "1rem",
          }}
        >
          <div
            className="admin-card"
            style={{
              width: "100%",
              maxWidth: "620px",
              backgroundColor: "#fff",
              borderRadius: "12px",
              padding: "1.5rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.2rem" }}>Open a Support Ticket</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{ background: "none", border: "none", fontSize: "1.5rem", cursor: "pointer", color: "#64748b" }}
              >
                ✕
              </button>
            </div>

            {feedback && (
              <div
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "6px",
                  marginBottom: "1rem",
                  fontSize: "0.85rem",
                  backgroundColor: feedback.type === "success" ? "#ecfdf5" : "#fef2f2",
                  color: feedback.type === "success" ? "#065f46" : "#991b1b",
                }}
              >
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleSubmitTicket}>
              <div style={{ marginBottom: "1rem" }}>
                <label className="admin-field-label">Subject *</label>
                <input
                  type="text"
                  className="admin-input"
                  placeholder="Summary of issue or question..."
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
                <div>
                  <label className="admin-field-label">Category</label>
                  <select
                    className="admin-input"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="Corporate Budget Policy">Corporate Budget Policy</option>
                    <option value="Treasury & Wallet Ledger">Treasury & Wallet Ledger</option>
                    <option value="Employee / Finance Access">Employee / Finance Access</option>
                    <option value="Vendor / Merchant Code">Vendor / Merchant Code</option>
                    <option value="Subscription / Billing">Subscription / Billing</option>
                    <option value="Technical Integration">Technical Integration</option>
                  </select>
                </div>

                <div>
                  <label className="admin-field-label">Priority</label>
                  <select
                    className="admin-input"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: "1.25rem" }}>
                <label className="admin-field-label">Detailed Description *</label>
                <textarea
                  className="admin-input"
                  rows={4}
                  placeholder="Provide complete context, affected employee IDs, policy names, or steps to reproduce..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", borderTop: "1px solid #e2e8f0", paddingTop: "1rem" }}>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={() => setShowModal(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={submitting}
                >
                  {submitting ? "Submitting..." : "Submit Ticket"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
