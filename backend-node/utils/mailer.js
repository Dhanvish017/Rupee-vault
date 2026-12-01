const nodemailer = require('nodemailer');

let cachedTransporter = null;

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (process.env.SMTP_USERNAME || '').trim();
  const pass = (process.env.SMTP_PASSWORD || '').replace(/\s+/g, '');
  const useSsl = String(process.env.SMTP_USE_SSL || 'false').toLowerCase() === 'true';
  const useTls = String(process.env.SMTP_USE_TLS || 'true').toLowerCase() === 'true';
  const mailFrom = (process.env.MAIL_FROM || user || 'no-reply@erupee.local').trim();

  return { host, port, user, pass, useSsl, useTls, mailFrom };
}

function getTransporter() {
  if (cachedTransporter) return cachedTransporter;
  const cfg = getSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return null;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.useSsl || cfg.port === 465,
    requireTLS: !cfg.useSsl && cfg.useTls,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  return cachedTransporter;
}

function isLocalDemoAddress(email) {
  return email.trim().toLowerCase().endsWith('.local');
}

async function sendOtpEmail({ to, code, purpose = 'signin' }) {
  const recipient = to.trim().toLowerCase();
  const cfg = getSmtpConfig();
  const transporter = getTransporter();

  const isReset = purpose === 'password_reset';
  const subject = isReset
    ? 'Rupee Vault — Password Reset Verification Code'
    : 'Rupee Vault — Your Sign-In Verification Code';

  const heading = isReset ? 'Password Reset Code' : 'Sign-In Verification Code';
  const description = isReset
    ? 'Use the 6-digit code below to reset your Rupee Vault password. This code expires in 10 minutes.'
    : 'Use the 6-digit code below to complete your sign-in to Rupee Vault. This code expires in 10 minutes.';

  const textBody = `${heading}: ${code}\n\n${description}\n\nIf you did not request this, you can safely ignore this email.`;
  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
      <h2 style="margin: 0 0 12px; color: #1e1b4b; font-size: 20px;">Rupee Vault</h2>
      <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.5;">${description}</p>
      <div style="margin: 20px 0; padding: 16px; background: #ece9fb; border-radius: 8px; text-align: center;">
        <span style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #312e81; font-family: monospace;">${code}</span>
      </div>
      <p style="margin: 0; color: #64748b; font-size: 12px;">Keep your account secure. Never share this code with anyone.</p>
    </div>
  `;

  if (!transporter || isLocalDemoAddress(recipient)) {
    console.log(`[OTP:${purpose}] Local console delivery for ${recipient}: ${code}`);
    return { deliveryMode: 'console', sent: false };
  }

  await transporter.sendMail({
    from: `"Rupee Vault Security" <${cfg.mailFrom}>`,
    to: recipient,
    subject,
    text: textBody,
    html: htmlBody,
  });

  console.log(`[OTP:${purpose}] Email sent via SMTP (${cfg.host}) to ${recipient}`);
  return { deliveryMode: 'email', sent: true };
}

module.exports = {
  sendOtpEmail,
  isLocalDemoAddress,
};
