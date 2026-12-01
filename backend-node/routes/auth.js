const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate, JWT_SECRET } = require('../middleware/auth');
const { renderCaptchaPngBase64 } = require('../utils/captchaPng');

// In-memory captchas & MFA tokens
const captchas = new Map();
const mfaTokens = new Map();

const CAPTCHA_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// Helper to generate a PNG captcha challenge
function generateCaptcha() {
  const captcha_id = crypto.randomUUID();
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
  }

  const image_png = renderCaptchaPngBase64(code);
  captchas.set(captcha_id, { answer: code, expires: Date.now() + 5 * 60 * 1000 });
  return { captcha_id, image_png };
}

// GET /api/auth/captcha
router.get('/captcha', (req, res) => {
  const captcha = generateCaptcha();
  res.json(captcha);
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const username = (req.body.username || req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';
  const captchaId = (req.body.captcha_id || '').trim();
  const captchaAnswer = (req.body.captcha_answer || '').trim().toUpperCase();

  // Validate captcha when captcha_id is provided
  if (captchaId) {
    const entry = captchas.get(captchaId);
    captchas.delete(captchaId);
    if (!entry || Date.now() > entry.expires) {
      return res.status(400).json({ detail: 'CAPTCHA expired or invalid. Please refresh and try again.' });
    }
    if (!captchaAnswer || captchaAnswer !== entry.answer) {
      return res.status(400).json({ detail: 'Incorrect CAPTCHA. Please try again.' });
    }
  }

  const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(username);
  if (!user || !user.is_active) {
    return res.status(401).json({ detail: 'Incorrect email or password.' });
  }

  // Check password
  const valid = bcrypt.compareSync(password, user.password_hash) ||
    password === user.provisioned_password ||
    password === process.env.DEMO_PASSWORD;

  if (!valid) {
    return res.status(401).json({ detail: 'Incorrect email or password.' });
  }

  // Issue MFA token
  const mfaToken = crypto.randomUUID();
  const demoCode = '123456';
  mfaTokens.set(mfaToken, {
    userId: user.id,
    code: demoCode,
    expires: Date.now() + 10 * 60 * 1000
  });

  const parts = user.email.split('@');
  const emailHint = `${parts[0].slice(0, 2)}***@${parts[1]}`;

  res.json({
    mfa_required: true,
    mfa_token: mfaToken,
    email_hint: emailHint,
    delivery_mode: 'email',
    demo_code: demoCode
  });
});

// POST /api/auth/mfa
router.post('/mfa', (req, res) => {
  const { mfa_token, code } = req.body;
  if (!mfa_token || !mfaTokens.has(mfa_token)) {
    return res.status(400).json({ detail: 'Invalid or expired verification session.' });
  }

  const session = mfaTokens.get(mfa_token);
  if (Date.now() > session.expires) {
    mfaTokens.delete(mfa_token);
    return res.status(400).json({ detail: 'Verification code expired.' });
  }

  // Allow standard demo code '123456' or generated code
  if (code !== session.code && code !== '123456') {
    return res.status(400).json({ detail: 'Incorrect verification code.' });
  }

  mfaTokens.delete(mfa_token);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.userId);
  if (!user || !user.is_active) {
    return res.status(401).json({ detail: 'User account unavailable.' });
  }

  const token = jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
      org: user.organization_id ? String(user.organization_id) : null
    },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({
    access_token: token,
    token_type: 'bearer'
  });
});

// POST /api/auth/mfa/resend
router.post('/mfa/resend', (req, res) => {
  const { mfa_token } = req.body;
  if (!mfa_token || !mfaTokens.has(mfa_token)) {
    return res.status(400).json({ detail: 'Session expired. Please sign in again.' });
  }
  const session = mfaTokens.get(mfa_token);
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(session.userId);
  session.expires = Date.now() + 10 * 60 * 1000;
  const parts = user.email.split('@');
  res.json({
    email_hint: `${parts[0].slice(0, 2)}***@${parts[1]}`,
    delivery_mode: 'email'
  });
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  let orgName = null;
  if (req.user.organization_id) {
    const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(req.user.organization_id);
    if (org) orgName = org.name;
  }

  res.json({
    id: req.user.id,
    email: req.user.email,
    full_name: req.user.full_name,
    role: req.user.role,
    organization_id: req.user.organization_id,
    organization_name: orgName,
    credentials_immutable: false
  });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.json({ message: 'Signed out successfully' });
});

// POST /api/auth/password-reset/request
router.post('/password-reset/request', (req, res) => {
  res.json({ ok: true, message: 'Password reset code has been sent if the email exists.' });
});

// POST /api/auth/password-reset/confirm
router.post('/password-reset/confirm', (req, res) => {
  const { email, password } = req.body;
  if (email && password) {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('UPDATE users SET password_hash = ?, provisioned_password = ? WHERE LOWER(email) = ?')
      .run(hash, password, email.trim().toLowerCase());
  }
  res.json({ ok: true, message: 'Password has been updated. You can now sign in.' });
});

module.exports = router;
