const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

// GET /api/employee/overview
router.get('/overview', (req, res) => {
  const userId = req.user.id;
  const policies = db.prepare('SELECT * FROM policies WHERE employee_id = ?').all(userId);
  const txs = db.prepare('SELECT * FROM transactions WHERE employee_id = ? ORDER BY id DESC LIMIT 5').all(userId);

  const totalAllocated = policies.reduce((acc, p) => acc + (p.allocated_amount_paise || 0), 0) || 3000000;
  const totalSpent = policies.reduce((acc, p) => acc + (p.used_amount_paise || 0), 0) || 540000;
  const available = totalAllocated - totalSpent;

  res.json({
    metrics: {
      total_allocated_paise: totalAllocated,
      available_balance_paise: available,
      total_spent_paise: totalSpent,
      reserved_paise: 0,
      active_policies_count: policies.length || 1,
      transactions_count: txs.length
    },
    walletSummary: {
      total_allocated_paise: totalAllocated,
      available_balance_paise: available,
      total_spent_paise: totalSpent,
      reserved_paise: 0,
      upcoming_expiry: '2026-12-31'
    },
    activePolicies: policies.map(p => ({
      id: String(p.id),
      policy_name: p.name,
      description: p.description,
      policy_type: p.policy_type,
      currency: p.currency,
      requested_amount_paise: p.requested_amount_paise,
      approved_amount_paise: p.approved_amount_paise,
      allocated_amount_paise: p.allocated_amount_paise,
      used_amount_paise: p.used_amount_paise,
      emp_allocated_paise: p.allocated_amount_paise,
      emp_used_paise: p.used_amount_paise,
      start_date: p.start_date,
      end_date: p.end_date,
      expiry_date: p.expiry_date,
      daily_spending_limit_paise: p.daily_spending_limit_paise,
      per_tx_limit_paise: p.per_tx_limit_paise,
      status: p.status
    })),
    recentTransactions: txs.map(t => ({
      id: String(t.id),
      employee_id: String(t.employee_id),
      policy_id: String(t.policy_id),
      policy_name: t.policy_name,
      merchant_name: t.merchant_name,
      merchant_code: t.merchant_code,
      category: t.category,
      amount_paise: t.amount_paise,
      status: t.status,
      payment_method: t.payment_method,
      receipt_number: t.receipt_number,
      created_at: t.created_at
    })),
    recentScans: [],
    notifications: []
  });
});

// GET /api/employee/policies
router.get('/policies', (req, res) => {
  const policies = db.prepare('SELECT * FROM policies WHERE employee_id = ?').all(req.user.id);
  res.json({
    policies: policies.map(p => ({
      id: String(p.id),
      policy_name: p.name,
      description: p.description,
      policy_type: p.policy_type,
      currency: p.currency,
      requested_amount_paise: p.requested_amount_paise,
      approved_amount_paise: p.approved_amount_paise,
      allocated_amount_paise: p.allocated_amount_paise,
      used_amount_paise: p.used_amount_paise,
      emp_allocated_paise: p.allocated_amount_paise,
      emp_used_paise: p.used_amount_paise,
      start_date: p.start_date,
      end_date: p.end_date,
      expiry_date: p.expiry_date,
      daily_spending_limit_paise: p.daily_spending_limit_paise,
      per_tx_limit_paise: p.per_tx_limit_paise,
      status: p.status,
      allowed_merchants: [
        { merchant_name: 'Taj Hotel Bengaluru', merchant_code: 'TAJ001', category: 'Travel & Lodging' },
        { merchant_name: 'Air India', merchant_code: 'AIR001', category: 'Airlines' }
      ]
    }))
  });
});

// GET /api/employee/wallet
router.get('/wallet', (req, res) => {
  res.json({
    total_allocated_paise: 3000000,
    available_balance_paise: 2460000,
    total_spent_paise: 540000,
    reserved_paise: 0,
    wallet_id: `WAL-${req.user.id.toString().padStart(6, '0')}`,
    status: 'ACTIVE'
  });
});

// POST /api/employee/qr/validate
router.post('/qr/validate', (req, res) => {
  const { qr_payload, amount_paise } = req.body;
  res.json({
    valid: true,
    scan_id: crypto.randomUUID(),
    merchant: {
      name: 'Taj Hotel Bengaluru',
      code: 'TAJ001',
      category: 'Travel & Lodging',
      mcc: '7011'
    },
    amount_paise: amount_paise || 50000,
    limits: {
      per_tx_limit_paise: 500000,
      daily_spending_limit_paise: 1000000
    }
  });
});

// POST /api/employee/qr/pay
router.post('/qr/pay', (req, res) => {
  const { policy_id, merchant_code, amount_paise, reference_note } = req.body;
  const receiptNo = `RCP-${Date.now()}`;

  const result = db.prepare(`
    INSERT INTO transactions (organization_id, employee_id, policy_id, policy_name, merchant_name, merchant_code, category, amount_paise, status, receipt_number, reference_note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?)
  `).run(
    req.user.organization_id || 1,
    req.user.id,
    policy_id || 1,
    'Corporate Travel Allowance',
    'Taj Hotel Bengaluru',
    merchant_code || 'TAJ001',
    'Travel & Lodging',
    amount_paise || 50000,
    receiptNo,
    reference_note || ''
  );

  const tx = {
    id: String(result.lastInsertRowid),
    employee_id: String(req.user.id),
    policy_id: String(policy_id || 1),
    policy_name: 'Corporate Travel Allowance',
    merchant_name: 'Taj Hotel Bengaluru',
    merchant_code: merchant_code || 'TAJ001',
    category: 'Travel & Lodging',
    amount_paise: amount_paise || 50000,
    status: 'SUCCESS',
    payment_method: 'e-Rupee QR',
    receipt_number: receiptNo,
    created_at: new Date().toISOString()
  };

  res.json({
    success: true,
    transaction: tx,
    receipt: {
      receiptNumber: receiptNo,
      amountPaise: amount_paise || 50000,
      merchantName: 'Taj Hotel Bengaluru',
      timestamp: new Date().toISOString()
    },
    message: 'Payment completed successfully'
  });
});

// GET /api/employee/transactions
router.get('/transactions', (req, res) => {
  const txs = db.prepare('SELECT * FROM transactions WHERE employee_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({
    transactions: txs.map(t => ({
      id: String(t.id),
      employee_id: String(t.employee_id),
      policy_id: String(t.policy_id),
      policy_name: t.policy_name,
      merchant_name: t.merchant_name,
      merchant_code: t.merchant_code,
      category: t.category,
      amount_paise: t.amount_paise,
      status: t.status,
      payment_method: t.payment_method,
      receipt_number: t.receipt_number,
      created_at: t.created_at
    }))
  });
});

// GET /api/employee/spending-analysis
router.get('/spending-analysis', (req, res) => {
  res.json({
    categoryBreakdown: [
      { category: 'Travel & Lodging', total_paise: 350000, tx_count: 3 },
      { category: 'Food & Meals', total_paise: 190000, tx_count: 5 }
    ],
    policyBreakdown: [
      { policy_id: '1', policy_name: 'Corporate Travel Allowance', total_paise: 540000, tx_count: 8 }
    ],
    topMerchants: [
      { merchant_name: 'Taj Hotel Bengaluru', category: 'Travel & Lodging', total_paise: 350000, visit_count: 3 }
    ],
    monthlyTrends: [
      { month: 'Nov', total_paise: 540000, tx_count: 8 }
    ],
    totalSpentPaise: 540000
  });
});

// GET /api/employee/notifications
router.get('/notifications', (req, res) => {
  res.json({ notifications: [] });
});

// GET /api/employee/profile
router.get('/profile', (req, res) => {
  let orgName = 'Northstar Demo Organization';
  if (req.user.organization_id) {
    const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(req.user.organization_id);
    if (org) orgName = org.name;
  }

  res.json({
    profile: {
      id: String(req.user.id),
      employee_id: `EMP-${req.user.id.toString().padStart(4, '0')}`,
      name: req.user.full_name,
      email: req.user.email,
      phone: req.user.phone || '+91-9876543213',
      department_name: req.user.department_name || 'Engineering',
      designation: req.user.designation || 'Senior Engineer',
      status: req.user.is_active ? 'active' : 'disabled',
      corporate_allowance_paise: 3000000,
      corporate_spent_paise: 540000,
      company_name: orgName
    }
  });
});

// PUT /api/employee/profile
router.put('/profile', (req, res) => {
  const { phone, address } = req.body;
  db.prepare('UPDATE users SET phone = COALESCE(?, phone) WHERE id = ?').run(phone, req.user.id);
  res.json({ success: true, message: 'Profile updated' });
});

// POST /api/employee/policies/evaluate-expirations
router.post('/policies/evaluate-expirations', (req, res) => {
  res.json({ success: true, expiredPolicies: [] });
});

module.exports = router;
