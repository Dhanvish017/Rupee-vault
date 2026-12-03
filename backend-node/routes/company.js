const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');
const { encryptText, maskAccountNumber, isMaskedAccount } = require('../utils/crypto');
const { syncCompanyEmployeeRecord, syncOrgEmployees } = require('../services/employeeSync');

function secureVendorRecord(rawData) {
  if (!rawData || typeof rawData !== 'object') return rawData;
  const rawAcct = String(rawData.account || rawData.accountNumber || '').trim();
  if (!rawAcct || isMaskedAccount(rawAcct)) {
    return rawData;
  }
  const masked = maskAccountNumber(rawAcct);
  return {
    ...rawData,
    account: masked,
    accountLast4: rawAcct.slice(-4),
    accountNumberEnc: encryptText(rawAcct)
  };
}

router.use(authenticate);

function getRecord(orgId, collection, recordId) {
  const row = db.prepare('SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = ? AND record_id = ?')
    .get(orgId, collection, recordId);
  return row ? JSON.parse(row.data) : null;
}

function listRecords(orgId, collection) {
  const rows = db.prepare('SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = ? ORDER BY id')
    .all(orgId, collection);
  return rows.map(r => ({ id: r.record_id, ...JSON.parse(r.data) }));
}

function putRecord(orgId, collection, recordId, data) {
  const key = String(recordId);
  const payload = JSON.stringify({ ...data, id: key });
  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `).run(orgId, collection, key, payload);
  return { id: key, ...data };
}

// GET /api/company/data
router.get('/data', (req, res) => {
  // If user is super_admin or has no organization attached:
  if (req.user.role === 'super_admin' || !req.user.organization_id) {
    return res.json({
      companyName: 'Platform Administration',
      profile: null,
      budgets: {},
      billers: [],
      vendors: [],
      properties: [],
      employees: [],
      subscriptions: [],
      payments: [],
      approvalRules: {
        thresholdPaise: 10000000,
        alwaysApprovalCategories: ['salary', 'security agency'],
        requiredApprovers: 1
      }
    });
  }

  const orgId = req.user.organization_id;
  syncOrgEmployees(orgId);
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
  if (!org) {
    return res.status(404).json({ detail: 'Organization not found' });
  }

  const profile = getRecord(orgId, 'profile', 'profile');
  const budgets = getRecord(orgId, 'budgets', 'default') || {};
  const approvalRules = getRecord(orgId, 'approval_rules', 'default') || {
    thresholdPaise: 10000000,
    alwaysApprovalCategories: ['salary', 'security agency'],
    requiredApprovers: 1
  };

  res.json({
    companyName: org.name,
    profile,
    budgets,
    billers: listRecords(orgId, 'billers'),
    vendors: listRecords(orgId, 'vendors').map(({ accountNumberEnc, ...rest }) => rest),
    properties: listRecords(orgId, 'properties'),
    employees: listRecords(orgId, 'employees'),
    subscriptions: listRecords(orgId, 'subscriptions'),
    payments: listRecords(orgId, 'payment_requests'),
    approvalRules
  });
});

// PUT /api/company/data/:collection/:id
router.put('/data/:collection/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { collection, id } = req.params;
  let record = req.body.record || req.body;
  if (collection === 'employees') {
    record = syncCompanyEmployeeRecord(orgId, id, record);
  } else if (collection === 'vendors') {
    record = secureVendorRecord(record);
  }
  const saved = putRecord(orgId, collection, id, record);
  if (collection === 'vendors' && saved && typeof saved === 'object') {
    const { accountNumberEnc, ...publicVendor } = saved;
    return res.json({ record: publicVendor });
  }
  res.json({ record: saved });
});

// DELETE /api/company/data/:collection/:id
router.delete('/data/:collection/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { collection, id } = req.params;
  db.prepare('DELETE FROM new_ui_records WHERE organization_id = ? AND collection = ? AND record_id = ?')
    .run(orgId, collection, id);
  res.json({ ok: true });
});

// POST /api/company/data/import
router.post('/data/import', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { profile, budgets, billers, vendors, properties, employees, subscriptions, legacyPayments } = req.body;

  if (profile) putRecord(orgId, 'profile', 'profile', profile);
  if (budgets) putRecord(orgId, 'budgets', 'default', budgets);
  if (Array.isArray(billers)) billers.forEach(b => putRecord(orgId, 'billers', b.id || Math.random().toString(36).slice(2), b));
  if (Array.isArray(vendors)) vendors.forEach(v => putRecord(orgId, 'vendors', v.id || Math.random().toString(36).slice(2), v));
  if (Array.isArray(properties)) properties.forEach(p => putRecord(orgId, 'properties', p.id || Math.random().toString(36).slice(2), p));
  if (Array.isArray(employees)) employees.forEach(e => putRecord(orgId, 'employees', e.id || Math.random().toString(36).slice(2), e));
  if (Array.isArray(subscriptions)) subscriptions.forEach(s => putRecord(orgId, 'subscriptions', s.id || Math.random().toString(36).slice(2), s));
  if (Array.isArray(legacyPayments)) legacyPayments.forEach(lp => putRecord(orgId, 'payment_requests', lp.id || lp.ref || Math.random().toString(36).slice(2), lp));

  res.json({
    insertedCounts: {
      profile: profile ? 1 : 0,
      budgets: budgets ? 1 : 0,
      billers: billers ? billers.length : 0,
      vendors: vendors ? vendors.length : 0,
      properties: properties ? properties.length : 0,
      employees: employees ? employees.length : 0,
      subscriptions: subscriptions ? subscriptions.length : 0
    },
    legacyPaymentsImported: legacyPayments ? legacyPayments.length : 0
  });
});

// POST /api/company/data/employees/import
router.post('/data/employees/import', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { employees } = req.body;
  if (Array.isArray(employees)) {
    employees.forEach(e => {
      const recId = e.id || e.employeeId || Math.random().toString(36).slice(2);
      const masked = syncCompanyEmployeeRecord(orgId, recId, e);
      putRecord(orgId, 'employees', recId, masked);
    });
  }
  res.json({ insertedCount: employees ? employees.length : 0 });
});

// GET /api/company/approval-rules
router.get('/approval-rules', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const rules = getRecord(orgId, 'approval_rules', 'default') || {
    thresholdPaise: 10000000,
    alwaysApprovalCategories: ['salary', 'security agency'],
    requiredApprovers: 1
  };
  res.json(rules);
});

// POST /api/company/users
router.post('/users', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { email, password, role } = req.body;
  if (!email || !password) return res.status(400).json({ detail: 'Email and password required' });

  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(email.trim().toLowerCase(), email.split('@')[0], hash, password, role || 'employee', orgId);

  res.json({
    user: {
      id: String(result.lastInsertRowid),
      email,
      role: role || 'employee'
    }
  });
});

// GET /api/company/my-organization
router.get('/my-organization', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
  res.json({
    organization: org ? {
      id: String(org.id),
      name: org.name,
      cin: org.cin_number,
      gstin: org.gst_number,
      status: org.status
    } : null
  });
});

module.exports = router;
