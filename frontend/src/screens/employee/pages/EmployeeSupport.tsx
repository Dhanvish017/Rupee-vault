import { HelpIcon } from "../../../components/Icons";

export default function EmployeeSupport() {
  const faqs = [
    {
      q: "How does the Corporate Digital Rupee (e₹) wallet work?",
      a: "Your organization assigns budget policies to your corporate wallet. When you scan an authorized merchant's QR code, the payment is validated against the policy rules and debited directly from your corporate allowance.",
    },
    {
      q: "What happens if I scan an unauthorized merchant?",
      a: "If the merchant's category or code does not match your active policy guidelines, the payment is instantly declined with an explanation. The scan attempt is logged for corporate security and audit compliance.",
    },
    {
      q: "What is Automated Policy Expiry and Treasury Return?",
      a: "Each corporate budget policy has a validity period. Once this period expires, any unused allowance remaining in your wallet is automatically returned to your organization's main treasury ledger.",
    },
    {
      q: "Can I use personal funds if my corporate allowance is insufficient?",
      a: "Corporate policies are strictly locked to your organization's digital rupee allowance. If a transaction amount exceeds your balance or per-transaction limit, ask your Org Admin or Finance Team to allocate an additional budget policy.",
    },
    {
      q: "Where can I view my payment receipts?",
      a: "Every successful payment generates a digital receipt with a unique receipt number, merchant details, and date. You can view and print receipts anytime under the Transactions tab.",
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div className="admin-card" style={{ padding: "20px 24px" }}>
        <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#1e1b4b" }}>
          Help &amp; Employee Support
        </h1>
      </div>

      {/* FAQs */}
      <div className="admin-card" style={{ padding: "24px" }}>
        <h2 style={{ margin: "0 0 16px", fontSize: "16px", fontWeight: 700, color: "#1e1b4b", display: "flex", alignItems: "center", gap: "8px" }}>
          <HelpIcon size={18} />
          Frequently Asked Questions
        </h2>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {faqs.map((f, idx) => (
            <div key={idx} style={{ padding: "14px 16px", background: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: "14px", fontWeight: 700, color: "#1e1b4b", marginBottom: "6px" }}>
                {f.q}
              </div>
              <div style={{ fontSize: "13px", color: "#475569", lineHeight: "1.5" }}>
                {f.a}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
