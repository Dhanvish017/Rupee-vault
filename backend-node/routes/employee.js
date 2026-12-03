const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

function getEmployeeWalletStats(userId) {
  const policies = db.prepare('SELECT * FROM policies WHERE employee_id = ?').all(userId);
  const settledTxs = db.prepare(
    "SELECT amount_paise FROM transactions WHERE employee_id = ? AND UPPER(COALESCE(status, 'SUCCESS')) = 'SUCCESS'"
  ).all(userId);

  const totalAllocated = policies.reduce((acc, p) => acc + (Number(p.allocated_amount_paise) || 0), 0);
  const policyUsed = policies.reduce((acc, p) => acc + (Number(p.used_amount_paise) || 0), 0);
  const txSpent = settledTxs.reduce((acc, t) => acc + (Number(t.amount_paise) || 0), 0);
  const totalSpent = txSpent > 0 ? txSpent : policyUsed;
  const available = Math.max(0, totalAllocated - totalSpent);

  return { policies, totalAllocated, totalSpent, available };
}

// GET /api/employee/overview
router.get('/overview', (req, res) => {
  const userId = req.user.id;
  const { policies, totalAllocated, totalSpent, available } = getEmployeeWalletStats(userId);
  const txs = db.prepare('SELECT * FROM transactions WHERE employee_id = ? ORDER BY id DESC LIMIT 5').all(userId);
  const totalTxCount = db.prepare('SELECT COUNT(*) AS count FROM transactions WHERE employee_id = ?').get(userId).count;
  const activePoliciesCount = policies.filter((p) => String(p.status || '').toLowerCase() === 'active').length;
  const latestExpiry = policies.map((p) => p.expiry_date || p.end_date).filter(Boolean).sort()[0] || null;

  res.json({
    metrics: {
      total_allocated_paise: totalAllocated,
      available_balance_paise: available,
      total_spent_paise: totalSpent,
      reserved_paise: 0,
      active_policies_count: activePoliciesCount,
      transactions_count: totalTxCount
    },
    walletSummary: {
      total_allocated_paise: totalAllocated,
      available_balance_paise: available,
      total_spent_paise: totalSpent,
      reserved_paise: 0,
      upcoming_expiry: latestExpiry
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
  const { totalAllocated, totalSpent, available } = getEmployeeWalletStats(req.user.id);
  res.json({
    total_allocated_paise: totalAllocated,
    available_balance_paise: available,
    total_spent_paise: totalSpent,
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
  const { policy_id, merchant_code, merchant_name, category, amount_paise, reference_note } = req.body;
  const receiptNo = `RCP-${Date.now()}`;
  const amtPaise = Number(amount_paise) || 50000;
  const pol = policy_id
    ? db.prepare('SELECT id, name FROM policies WHERE id = ? AND employee_id = ?').get(policy_id, req.user.id)
    : null;
  const resolvedPolicyId = pol ? pol.id : (policy_id || null);
  const resolvedPolicyName = pol ? pol.name : 'Corporate Allowance';
  const resolvedMerchantName = String(merchant_name || 'Merchant').trim();
  const resolvedMerchantCode = String(merchant_code || '').trim() || 'MERCHANT';
  const resolvedCategory = String(category || 'General').trim();

  const result = db.prepare(`
    INSERT INTO transactions (organization_id, employee_id, policy_id, policy_name, merchant_name, merchant_code, category, amount_paise, status, receipt_number, reference_note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?)
  `).run(
    req.user.organization_id || 1,
    req.user.id,
    resolvedPolicyId,
    resolvedPolicyName,
    resolvedMerchantName,
    resolvedMerchantCode,
    resolvedCategory,
    amtPaise,
    receiptNo,
    reference_note || ''
  );

  if (pol) {
    db.prepare('UPDATE policies SET used_amount_paise = COALESCE(used_amount_paise, 0) + ? WHERE id = ?')
      .run(amtPaise, pol.id);
  }

  const tx = {
    id: String(result.lastInsertRowid),
    employee_id: String(req.user.id),
    policy_id: resolvedPolicyId != null ? String(resolvedPolicyId) : '',
    policy_name: resolvedPolicyName,
    merchant_name: resolvedMerchantName,
    merchant_code: resolvedMerchantCode,
    category: resolvedCategory,
    amount_paise: amtPaise,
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
      amountPaise: amtPaise,
      merchantName: resolvedMerchantName,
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
  const userId = req.user.id;
  const txs = db.prepare(`
    SELECT id, policy_id, policy_name, merchant_name, category, amount_paise, created_at
    FROM transactions
    WHERE employee_id = ? AND UPPER(COALESCE(status, 'SUCCESS')) = 'SUCCESS'
    ORDER BY created_at DESC, id DESC
  `).all(userId);

  let totalSpentPaise = 0;
  const categoryMap = new Map();
  const policyMap = new Map();
  const merchantMap = new Map();
  const monthMap = new Map();

  for (const t of txs) {
    const amount = Number(t.amount_paise) || 0;
    totalSpentPaise += amount;

    const categoryName = String(t.category || 'Uncategorized').trim() || 'Uncategorized';
    const catEntry = categoryMap.get(categoryName) || { category: categoryName, total_paise: 0, tx_count: 0 };
    catEntry.total_paise += amount;
    catEntry.tx_count += 1;
    categoryMap.set(categoryName, catEntry);

    const policyId = t.policy_id != null ? String(t.policy_id) : '';
    const policyName = String(t.policy_name || 'Corporate Allowance').trim() || 'Corporate Allowance';
    const polKey = `${policyId}::${policyName}`;
    const polEntry = policyMap.get(polKey) || { policy_id: policyId, policy_name: policyName, total_paise: 0, tx_count: 0 };
    polEntry.total_paise += amount;
    polEntry.tx_count += 1;
    policyMap.set(polKey, polEntry);

    const merchantName = String(t.merchant_name || 'Merchant').trim() || 'Merchant';
    const merchKey = `${merchantName}::${categoryName}`;
    const merchEntry = merchantMap.get(merchKey) || {
      merchant_name: merchantName,
      category: categoryName,
      total_paise: 0,
      visit_count: 0
    };
    merchEntry.total_paise += amount;
    merchEntry.visit_count += 1;
    merchantMap.set(merchKey, merchEntry);

    const rawDate = String(t.created_at || '').trim();
    const normalizedDate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(rawDate)
      ? `${rawDate.replace(' ', 'T')}Z`
      : rawDate;
    const dt = normalizedDate ? new Date(normalizedDate) : null;
    const hasValidDate = dt && !Number.isNaN(dt.getTime());
    const monthKey = hasValidDate
      ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
      : 'unknown';
    const monthLabel = hasValidDate
      ? dt.toLocaleString('en-IN', { month: 'short', year: 'numeric' })
      : 'Unknown';
    const monthEntry = monthMap.get(monthKey) || { key: monthKey, month: monthLabel, total_paise: 0, tx_count: 0 };
    monthEntry.total_paise += amount;
    monthEntry.tx_count += 1;
    monthMap.set(monthKey, monthEntry);
  }

  const categoryBreakdown = Array.from(categoryMap.values()).sort((a, b) => b.total_paise - a.total_paise);
  const policyBreakdown = Array.from(policyMap.values()).sort((a, b) => b.total_paise - a.total_paise);
  const topMerchants = Array.from(merchantMap.values())
    .sort((a, b) => b.total_paise - a.total_paise)
    .slice(0, 10);
  const monthlyTrends = Array.from(monthMap.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ month, total_paise, tx_count }) => ({ month, total_paise, tx_count }));

  res.json({
    categoryBreakdown,
    policyBreakdown,
    topMerchants,
    monthlyTrends,
    totalSpentPaise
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
