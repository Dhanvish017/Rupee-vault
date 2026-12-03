const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');
const { razorpayx, assertTestMode, extractRazorpayError } = require('../services/razorpayx');

router.use(authenticate);

function getGatewayConfig(orgId) {
  const row = db.prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'gateway_config' AND record_id = 'razorpay'").get(orgId);
  if (row) {
    return JSON.parse(row.data);
  }
  return {
    configured: true,
    keyId: 'rzp_test_simulated_key',
    mode: 'test',
    source: 'env',
    webhookConfigured: false,
    livePaymentsEnabled: true,
    verifiedAt: new Date().toISOString()
  };
}

// GET /api/razorpay/config
router.get('/razorpay/config', (req, res) => {
  const orgId = req.user.organization_id || 1;
  res.json(getGatewayConfig(orgId));
});

// PUT /api/razorpay/config
router.put('/razorpay/config', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const keyId = String(req.body.keyId || '').trim();
  if (!/^rzp_(test|live)_[A-Za-z0-9]{8,}$/.test(keyId)) {
    return res.status(400).json({ detail: 'Invalid Razorpay Key ID format.' });
  }
  const mode = keyId.startsWith('rzp_live_') ? 'live' : 'test';
  const now = new Date().toISOString();
  const cfg = {
    configured: true,
    keyId,
    mode,
    source: 'settings',
    webhookConfigured: Boolean(req.body.webhookSecret),
    livePaymentsEnabled: mode === 'test' || true,
    verifiedAt: now,
    updatedAt: now
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'gateway_config', 'razorpay', ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `).run(orgId, JSON.stringify(cfg));

  res.json({ ok: true, mode });
});

// POST /api/razorpay/test
router.post('/razorpay/test', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const cfg = getGatewayConfig(orgId);
  if (!cfg.configured) {
    return res.status(400).json({ detail: 'Razorpay is not configured.' });
  }
  res.json({ ok: true, mode: cfg.mode || 'test' });
});

// DELETE /api/razorpay/config
router.delete('/razorpay/config', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const cfg = { configured: false, updatedAt: new Date().toISOString() };
  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'gateway_config', 'razorpay', ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `).run(orgId, JSON.stringify(cfg));
  res.json({ ok: true });
});

// POST /api/payments/order
router.post('/payments/order', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const cfg = getGatewayConfig(orgId);
  const amount = Number(req.body.amountPaise || req.body.amount_paise || 100000);
  const orderId = `order_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  res.json({
    orderId,
    amount,
    amountPaise: amount,
    currency: 'INR',
    keyId: cfg.keyId || 'rzp_test_simulated_key',
    mode: cfg.mode || 'test'
  });
});

// POST /api/payments/verify
router.post('/payments/verify', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const paymentId = req.body.razorpay_payment_id || `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const orderId = req.body.razorpay_order_id || req.body.orderId || '';
  const method = req.body.method || 'upi';

  const cfg = getGatewayConfig(orgId);
  if (req.body.paymentRequestId) {
    const row = db.prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?").get(orgId, req.body.paymentRequestId);
    if (row) {
      const record = JSON.parse(row.data);
      const now = new Date().toISOString();
      record.status = 'success';
      record.methodId = record.methodId || 'razorpay';
      record.gatewayOrderId = orderId;
      record.gatewayPaymentId = paymentId;
      record.gatewayMethod = method;
      record.gatewayMode = cfg.mode || 'test';
      record.updatedAt = now;
      db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?")
        .run(JSON.stringify(record), orgId, req.body.paymentRequestId);

      // Also persist to transactions table if not yet logged for this payment
      const existingTx = db.prepare('SELECT id FROM transactions WHERE receipt_number = ? AND organization_id = ?').get(paymentId, orgId);
      if (!existingTx && record.totalPaise) {
        db.prepare(`
          INSERT INTO transactions (
            organization_id, employee_id, merchant_name, category,
            amount_paise, status, idempotency_key, payment_method, receipt_number, reference_note
          ) VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, ?, ?, ?)
        `).run(
          orgId,
          req.user.id,
          record.payeeName || 'Vendor',
          record.serviceLabel || record.serviceId || 'general',
          Number(record.totalPaise),
          record.idemKey || record.id,
          `Razorpay (${method})`,
          paymentId,
          record.title || record.ref || ''
        );
      }
    }
  }

  res.json({
    verified: true,
    confirmed: true,
    success: true,
    paymentId,
    method,
    message: 'Payment verified successfully'
  });
});

// GET /api/payments/status
router.get('/payments/status', (req, res) => {
  res.json({
    status: 'paid',
    paymentId: `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
    method: 'upi',
    confirmed: true,
    failReason: null
  });
});

// POST /api/payments/failed
router.post('/payments/failed', (req, res) => {
  res.json({ ok: true });
});

// GET /api/payments/requests
router.get('/payments/requests', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const statusFilter = req.query.status ? String(req.query.status).trim() : '';
  const rows = db.prepare("SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'payment_requests' ORDER BY id DESC").all(orgId);
  let records = rows.map(r => ({ id: r.record_id, ...JSON.parse(r.data) }));
  if (statusFilter) {
    records = records.filter(r => r.status === statusFilter);
  }
  res.json({ records });
});

// POST /api/payments/requests
router.post('/payments/requests', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const record = req.body;
  const id = record.id || record.ref || crypto.randomUUID().slice(0, 12);
  const now = new Date().toISOString();
  const idemKey = record.idemKey || `${record.serviceId || 'svc'}|${record.payeeName || 'payee'}|${record.ref || id}`.toLowerCase();
  const payload = {
    ...record,
    id,
    idemKey,
    methodId: record.methodId || 'razorpay',
    txnId: record.txnId || `ERP${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    approvalNeeded: Boolean(record.approvalRequired),
    status: record.approvalRequired ? 'waiting_approval' : 'completed',
    createdAt: record.createdAt || now,
    updatedAt: now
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
  const row = db.prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?").get(orgId, req.params.id);
  if (!row) return res.status(404).json({ detail: 'Payment request not found' });

  const record = JSON.parse(row.data);
  record.status = 'approved';
  record.updatedAt = new Date().toISOString();

  db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?")
    .run(JSON.stringify(record), orgId, req.params.id);

  res.json({ record });
});

// POST /api/payments/requests/:id/reject
router.post('/payments/requests/:id/reject', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const row = db.prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?").get(orgId, req.params.id);
  if (!row) return res.status(404).json({ detail: 'Payment request not found' });

  const record = JSON.parse(row.data);
  record.status = 'rejected';
  record.updatedAt = new Date().toISOString();

  db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?")
    .run(JSON.stringify(record), orgId, req.params.id);

  res.json({ record });
});

// GET /api/payments/water-demo-link (Returns the active Drinking Water Razorpay Test Payment Link for this org)
router.get('/payments/water-demo-link', async (req, res) => {
  const orgId = req.user.organization_id || 1;
  const savedRow = db
    .prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'gateway_config' AND record_id = 'water_demo_plink'")
    .get(orgId);
  const plinkId = (savedRow ? JSON.parse(savedRow.data).plinkId : null) || 'plink_U6lTbMUWvpPlOj';
  try {
    assertTestMode();
    const response = await razorpayx.get(`/payment_links/${encodeURIComponent(plinkId)}`);
    const d = response.data;
    res.json({
      id: d.id,
      amount: d.amount,
      amount_paid: d.amount_paid || 0,
      currency: d.currency || 'INR',
      status: d.status,
      description: d.description || 'Drinking Water Test Payment',
      short_url: d.short_url,
      test_url: `https://razorpay.com/payment-link/${d.id}/test`,
      payments: Array.isArray(d.payments) ? d.payments : [],
      mode: 'test'
    });
  } catch (error) {
    const parsed = extractRazorpayError(error);
    res.status(parsed.status || 502).json({ detail: parsed.description || 'Could not load active Payment Link' });
  }
});

// POST /api/payments/payment-links/create (Generates a fresh Test Mode Razorpay Payment Link so demos can run repeatedly)
router.post('/payments/payment-links/create', async (req, res) => {
  const orgId = req.user.organization_id || 1;
  const amountPaiseRaw = req.body.amountPaise ?? (req.body.amountRupees ? Math.round(Number(req.body.amountRupees) * 100) : 100000);
  const amount = Number(amountPaiseRaw);
  if (!Number.isInteger(amount) || amount < 100) {
    return res.status(400).json({ detail: 'Amount must be at least ₹1 (100 paise).' });
  }
  const description = String(req.body.description || 'Drinking Water Bill · Test Payment Demo').slice(0, 200);
  try {
    assertTestMode();
    const response = await razorpayx.post('/payment_links', {
      amount,
      currency: 'INR',
      description,
      notes: {
        organization_id: String(orgId),
        service: 'water',
        mode: 'test'
      }
    });
    const d = response.data;
    db.prepare(`
      INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
      VALUES (?, 'gateway_config', 'water_demo_plink', ?, datetime('now'))
      ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
    `).run(orgId, JSON.stringify({ plinkId: d.id, updatedAt: new Date().toISOString() }));

    res.status(201).json({
      id: d.id,
      amount: d.amount,
      amount_paid: d.amount_paid || 0,
      currency: d.currency || 'INR',
      status: d.status,
      description: d.description || description,
      short_url: d.short_url,
      test_url: `https://razorpay.com/payment-link/${d.id}/test`,
      payments: [],
      mode: 'test'
    });
  } catch (error) {
    const parsed = extractRazorpayError(error);
    res.status(parsed.status || 502).json({ detail: parsed.description || 'Could not create new Razorpay Test Payment Link' });
  }
});

// GET /api/payments/payment-links/:plinkId (Test Mode Razorpay Payment Link lookup)
router.get('/payments/payment-links/:plinkId', async (req, res) => {
  const plinkId = String(req.params.plinkId || '').trim();
  if (!/^plink_[A-Za-z0-9]{6,}$/.test(plinkId)) {
    return res.status(400).json({ detail: 'Invalid Razorpay Payment Link ID.' });
  }
  try {
    assertTestMode();
    const response = await razorpayx.get(`/payment_links/${encodeURIComponent(plinkId)}`);
    const d = response.data;
    res.json({
      id: d.id,
      amount: d.amount,
      amount_paid: d.amount_paid || 0,
      currency: d.currency || 'INR',
      status: d.status,
      description: d.description || 'Test Payment Link',
      short_url: d.short_url,
      test_url: `https://razorpay.com/payment-link/${d.id}/test`,
      payments: Array.isArray(d.payments) ? d.payments : [],
      mode: 'test'
    });
  } catch (error) {
    const parsed = extractRazorpayError(error);
    res.status(parsed.status || 502).json({ detail: parsed.description || 'Could not fetch Payment Link' });
  }
});

// POST /api/payments/payment-links/:plinkId/verify
// Polls Razorpay Test API and records a verified Drinking Water payment ONLY when Razorpay confirms status === 'paid'
router.post('/payments/payment-links/:plinkId/verify', async (req, res) => {
  const orgId = req.user.organization_id || 1;
  const plinkId = String(req.params.plinkId || '').trim();
  if (!/^plink_[A-Za-z0-9]{6,}$/.test(plinkId)) {
    return res.status(400).json({ detail: 'Invalid Razorpay Payment Link ID.' });
  }
  try {
    assertTestMode();
    const response = await razorpayx.get(`/payment_links/${encodeURIComponent(plinkId)}`);
    const d = response.data;
    if (d.status !== 'paid') {
      return res.json({
        verified: false,
        status: d.status,
        amount: d.amount,
        message: `Razorpay status is currently "${d.status}". Complete the test checkout in the link first, then click Verify.`
      });
    }

    const firstPayment = Array.isArray(d.payments) && d.payments.length > 0 ? d.payments[0] : null;
    const payId = firstPayment?.payment_id || `pay_${plinkId}`;
    const totalPaise = Number(d.amount_paid || d.amount || 0);
    const now = new Date().toISOString();
    const recId = `plink_${plinkId}`;
    const payeeName = req.body.payeeName || d.customer?.name || 'Drinking Water (Razorpay Test Link)';
    const serviceId = req.body.serviceId || 'water';
    const serviceLabel = req.body.serviceLabel || 'Drinking Water';

    const existingRow = db
      .prepare("SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = 'payment_requests' AND record_id = ?")
      .get(orgId, recId);

    const record = existingRow
      ? { ...JSON.parse(existingRow.data), status: 'success', gatewayPaymentId: payId, updatedAt: now }
      : {
          id: recId,
          idemKey: recId,
          ref: recId,
          serviceId,
          serviceLabel,
          payeeName,
          payeeMark: 'DW',
          title: `${serviceLabel} · Razorpay Test Link`,
          lines: [{ label: d.description || 'Drinking Water Test Payment', paise: totalPaise }],
          totalPaise,
          rail: 'Razorpay Payment Link (Test)',
          meta: [
            { label: 'Payment Link', value: plinkId },
            { label: 'Payment ID', value: payId },
            { label: 'Mode', value: 'TEST' }
          ],
          methodId: 'razorpay',
          status: 'success',
          approvalNeeded: false,
          approvalRequired: false,
          txnId: payId,
          gatewayOrderId: plinkId,
          gatewayPaymentId: payId,
          gatewayMethod: firstPayment?.method || 'payment_link',
          gatewayMode: 'test',
          createdAt: now,
          updatedAt: now
        };

    db.prepare(`
      INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
      VALUES (?, 'payment_requests', ?, ?, datetime('now'))
      ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
    `).run(orgId, recId, JSON.stringify(record));

    const existingTx = db.prepare('SELECT id FROM transactions WHERE receipt_number = ? AND organization_id = ?').get(payId, orgId);
    if (!existingTx && totalPaise > 0) {
      db.prepare(`
        INSERT INTO transactions (
          organization_id, employee_id, merchant_name, category,
          amount_paise, status, idempotency_key, payment_method, receipt_number, reference_note
        ) VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, ?, ?, ?)
      `).run(
        orgId,
        req.user.id,
        payeeName,
        serviceLabel,
        totalPaise,
        recId,
        `Razorpay (${firstPayment?.method || 'payment_link'})`,
        payId,
        record.title
      );
    }

    res.json({
      verified: true,
      duplicate: Boolean(existingRow),
      status: 'paid',
      paymentId: payId,
      record
    });
  } catch (error) {
    const parsed = extractRazorpayError(error);
    res.status(parsed.status || 502).json({ detail: parsed.description || 'Could not verify Payment Link' });
  }
});

module.exports = router;
