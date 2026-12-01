const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

// GET /api/razorpay/config
router.get('/razorpay/config', (req, res) => {
  res.json({
    keyId: 'rzp_test_simulated_key',
    currency: 'INR',
    enabled: true
  });
});

// GET /api/razorpay/test
router.get('/razorpay/test', (req, res) => {
  res.json({ ok: true, status: 'Simulated Razorpay Gateway Active' });
});

// POST /api/payments/order
router.post('/payments/order', (req, res) => {
  const { amount_paise } = req.body;
  const orderId = `order_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  res.json({
    orderId,
    amountPaise: amount_paise || 100000,
    currency: 'INR',
    keyId: 'rzp_test_simulated_key'
  });
});

// POST /api/payments/verify
router.post('/payments/verify', (req, res) => {
  res.json({
    success: true,
    paymentId: `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    message: 'Payment verified successfully'
  });
});

// GET /api/payments/requests
router.get('/payments/requests', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const rows = db.prepare('SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = "payment_requests"').all(orgId);
  res.json({
    records: rows.map(r => ({ id: r.record_id, ...JSON.parse(r.data) }))
  });
});

// POST /api/payments/requests
router.post('/payments/requests', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const record = req.body;
  const id = record.id || record.ref || crypto.randomUUID().slice(0, 12);
  const payload = {
    ...record,
    id,
    status: record.approvalRequired ? 'waiting_approval' : 'completed',
    createdAt: new Date().toISOString()
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'payment_requests', ?, ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `).run(orgId, id, JSON.stringify(payload));

  res.json({ record: payload, duplicate: false });
});

// POST /api/payments/requests/:id/approve
router.post('/payments/requests/:id/approve', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const row = db.prepare('SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = "payment_requests" AND record_id = ?').get(orgId, req.params.id);
  if (!row) return res.status(404).json({ detail: 'Payment request not found' });

  const record = JSON.parse(row.data);
  record.status = 'approved';
  record.updatedAt = new Date().toISOString();

  db.prepare('UPDATE new_ui_records SET data = ?, updated_at = datetime("now") WHERE organization_id = ? AND collection = "payment_requests" AND record_id = ?')
    .run(JSON.stringify(record), orgId, req.params.id);

  res.json({ record });
});

// POST /api/payments/requests/:id/reject
router.post('/payments/requests/:id/reject', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const row = db.prepare('SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = "payment_requests" AND record_id = ?').get(orgId, req.params.id);
  if (!row) return res.status(404).json({ detail: 'Payment request not found' });

  const record = JSON.parse(row.data);
  record.status = 'rejected';
  record.updatedAt = new Date().toISOString();

  db.prepare('UPDATE new_ui_records SET data = ?, updated_at = datetime("now") WHERE organization_id = ? AND collection = "payment_requests" AND record_id = ?')
    .run(JSON.stringify(record), orgId, req.params.id);

  res.json({ record });
});

module.exports = router;
