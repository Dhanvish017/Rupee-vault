const FAQ = [
  {
    q: "How do I add a new company to the platform?",
    a: "Navigate to the Companies page and click 'Add Company'. Fill in the company details including name, admin email, and initial configuration. The company admin will receive credentials via email.",
  },
  {
    q: "How can I suspend a company?",
    a: "Go to Companies, find the company, click the action menu (⋯), and select 'Suspend'. This will prevent all users of that company from making new payments while keeping their data intact.",
  },
  {
    q: "How do I generate platform reports?",
    a: "Visit the Reports section. You can generate Financial Summaries, Company Activity reports, Transaction reports, and Growth Analytics. Reports can be downloaded as CSV or PDF.",
  },
  {
    q: "What happens when a payment fails?",
    a: "Failed payments are automatically logged and the background reconciler retries settlement. You can view all failed payments in the Platform Logs section.",
  },
  {
    q: "How do I change Razorpay gateway settings?",
    a: "Use the authenticated Settings page in any environment. Keys are saved through /api/razorpay/config; only a fingerprint is retained. Configuration and status are supported, but Razorpay payments are not enabled in this deployment.",
  },
  {
    q: "How is my session stored?",
    a: "Sign-in issues a Bearer JWT held in browser sessionStorage. It ends with the browser session; no HTTPOnly cookie is used. Gateway secrets are never returned to the browser.",
  },
];

export default function AdminHelp() {
  return (
    <div className="admin-page">
      <div className="admin-page__header">
        <h1>Help & Support</h1>
        <p>Get help with platform administration</p>
      </div>

      <div className="admin-help-grid">
        {/* Quick Links */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>🚀 Quick Links</h3>
          </div>
          <div className="admin-help-links">
            <a href="#" className="admin-help-link">📖 Platform Documentation</a>
            <a href="#" className="admin-help-link">🔧 API Reference</a>
            <a href="#" className="admin-help-link">📧 Contact Technical Support</a>
            <a href="#" className="admin-help-link">🐛 Report a Bug</a>
            <a href="#" className="admin-help-link">💡 Feature Requests</a>
          </div>
        </div>

        {/* Contact */}
        <div className="admin-card">
          <div className="admin-card__header">
            <h3>📞 Contact Support</h3>
          </div>
          <div className="admin-help-contact">
            <div className="admin-help-contact__item">
              <strong>Email Support</strong>
              <p>support@rupeevault.com</p>
            </div>
            <div className="admin-help-contact__item">
              <strong>Phone Support</strong>
              <p>+91 1800-XXX-XXXX (Toll Free)</p>
            </div>
            <div className="admin-help-contact__item">
              <strong>Working Hours</strong>
              <p>Mon-Fri, 9:00 AM - 6:00 PM IST</p>
            </div>
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div className="admin-card" style={{ marginTop: 24 }}>
        <div className="admin-card__header">
          <h3>❓ Frequently Asked Questions</h3>
        </div>
        <div className="admin-faq-list">
          {FAQ.map((item, i) => (
            <details key={i} className="admin-faq-item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>

      {/* System Info */}
      <div className="admin-card" style={{ marginTop: 24 }}>
        <div className="admin-card__header">
          <h3>ℹ️ System Information</h3>
        </div>
        <div className="admin-system-info">
          <div className="admin-system-info__row">
            <span>Platform Version</span>
            <strong>Rupee Vault v0.1.0</strong>
          </div>
          <div className="admin-system-info__row">
            <span>Backend</span>
            <strong>FastAPI (Python)</strong>
          </div>
          <div className="admin-system-info__row">
            <span>Database</span>
            <strong>PostgreSQL</strong>
          </div>
          <div className="admin-system-info__row">
            <span>Payment Gateway</span>
            <strong>Razorpay config/status only — payments disabled</strong>
          </div>
          <div className="admin-system-info__row">
            <span>Session</span>
            <strong>Bearer JWT in browser sessionStorage</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
