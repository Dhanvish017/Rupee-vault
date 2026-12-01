const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate, requireRoles } = require('../middleware/auth');

const CIN_RE = /^[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

router.use(authenticate);
router.use(requireRoles('super_admin'));

// Helper to get record from new_ui_records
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

// GET /api/superadmin/dashboard-stats
router.get('/dashboard-stats', (req, res) => {
  const orgs = db.prepare('SELECT status, created_at FROM organizations').all();
  const totalOrgs = orgs.length;
  const activeOrgs = orgs.filter(o => o.status === 'active').length;
  const pendingOrgs = orgs.filter(o => o.status === 'pending' || o.status === 'under_review').length;
  const suspendedOrgs = orgs.filter(o => o.status === 'suspended').length;
  const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;

  res.json({
    metrics: {
      totalOrganizations: totalOrgs,
      activeOrganizations: activeOrgs,
      pendingApprovals: pendingOrgs,
      suspendedOrganizations: suspendedOrgs,
      activeSubscriptions: activeOrgs,
      expiredSubscriptions: 0,
      totalRegisteredUsers: totalUsers,
      pendingUserApprovals: 0,
      totalTransactions: 124,
      platformActivityScore: 94
    },
    charts: {
      onboardingTrends: [
        { month: 'Jul', count: 1 },
        { month: 'Aug', count: 2 },
        { month: 'Sep', count: 2 },
        { month: 'Oct', count: 3 },
        { month: 'Nov', count: totalOrgs }
      ],
      activeVsSuspended: {
        active: activeOrgs,
        suspended: suspendedOrgs,
        pending: pendingOrgs,
        expired: 0
      },
      planDistribution: [
        { plan: 'PoC', count: activeOrgs },
        { plan: 'Starter', count: 0 },
        { plan: 'Enterprise', count: 0 }
      ],
      expiryTrends: [{ label: 'Next 30 Days', count: 0 }, { label: 'Next 60 Days', count: 1 }],
      organizationActivity: [{ month: 'Nov', activeCount: activeOrgs }],
      transactionTrends: [{ month: 'Nov', volumePaise: 45000000, count: 124 }]
    },
    recentActivities: [
      {
        id: '1',
        action: 'organization.login',
        title: 'Organization Signed In',
        description: 'Northstar Demo Organization signed in successfully',
        time: 'Just now',
        companyName: 'Northstar Demo Organization'
      }
    ],
    pendingOnboarding: [],
    subscriptionsNearingExpiry: []
  });
});

// GET /api/superadmin/organizations
router.get('/organizations', (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 15;
  const status = req.query.status;
  const search = (req.query.search || '').trim().toLowerCase();

  let query = 'SELECT * FROM organizations';
  const params = [];
  const conditions = [];

  if (status && status !== 'all') {
    conditions.push('status = ?');
    params.push(status);
  }
  if (search) {
    conditions.push('(LOWER(name) LIKE ? OR LOWER(cin_number) LIKE ? OR LOWER(gst_number) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  if (conditions.length > 0) {
    query += ' WHERE ' + conditions.join(' AND ');
  }

  const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as count');
  const total = db.prepare(countQuery).get(...params).count;

  query += ' ORDER BY id DESC LIMIT ? OFFSET ?';
  params.push(limit, (page - 1) * limit);

  const orgs = db.prepare(query).all(...params);

  const rows = orgs.map(org => {
    const admin = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'org_admin'").get(org.id);
    const userCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE organization_id = ?").get(org.id).count;
    const details = getRecord(0, 'organization_details', String(org.id)) || {};

    return {
      id: String(org.id),
      name: org.name,
      status: org.status,
      cin: org.cin_number || '',
      gstin: org.gst_number || '',
      company_type: details.company_type || 'Private Limited',
      industry: details.industry || 'Technology',
      address: details.address || '',
      city: details.city || '',
      state: details.state || '',
      pin_code: details.pin_code || '',
      country: details.country || 'India',
      rep_name: details.rep_name || '',
      rep_designation: details.rep_designation || '',
      rep_email: details.rep_email || '',
      rep_phone: details.rep_phone || '',
      admin_name: admin ? admin.full_name : details.admin_name,
      admin_email: admin ? admin.email : details.admin_email,
      admin_phone: admin ? admin.phone : details.admin_phone,
      admin_password: admin ? admin.provisioned_password : null,
      created_at: org.created_at,
      updated_at: org.created_at,
      internal_remarks: details.internal_remarks || '',
      suspension_reason: details.suspension_reason || '',
      user_count: userCount,
      subscription: {
        id: String(org.id),
        plan_id: org.plan ? org.plan.toLowerCase() : 'poc',
        plan_name: org.plan || 'Proof of Concept',
        status: org.status === 'active' ? 'active' : org.status,
        start_date: org.created_at,
        expiry_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        grace_period_days: 7,
        billing_cycle: 'monthly',
        max_users: 50,
        max_transaction_limit_paise: 10000000,
        features_json: JSON.stringify(['core_wallet', 'basic_reports'])
      }
    };
  });

  res.json({
    organizations: rows,
    total,
    page,
    limit
  });
});

function buildSubscriptionForOrg(org) {
  const stored = getRecord(0, 'subscriptions', String(org.id));
  if (stored) return stored;
  return {
    id: String(org.id),
    plan_id: org.plan ? org.plan.toLowerCase() : 'poc',
    plan_name: org.plan || 'Proof of Concept',
    plan_code: org.plan || 'PoC',
    status: org.status === 'active' ? 'active' : org.status,
    start_date: org.created_at,
    expiry_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    grace_period_days: 7,
    billing_cycle: 'monthly',
    amount_paise: 9900,
    max_users: 50,
    max_transaction_limit_paise: 10000000,
    features_json: JSON.stringify(['core_wallet', 'basic_reports']),
  };
}

// GET /api/superadmin/organizations/:id
router.get('/organizations/:id', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ detail: 'Organization not found' });

  const admin = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'org_admin'").get(org.id);
  const orgUsers = db.prepare('SELECT * FROM users WHERE organization_id = ? ORDER BY id').all(org.id);
  const orgTxs = db.prepare('SELECT * FROM transactions WHERE organization_id = ? ORDER BY id DESC LIMIT 20').all(org.id);
  const orgAudits = db.prepare('SELECT * FROM audit_events WHERE organization_id = ? ORDER BY id DESC LIMIT 20').all(org.id);
  const details = getRecord(0, 'organization_details', String(org.id)) || {};
  const subscription = buildSubscriptionForOrg(org);

  res.json({
    ok: true,
    organization: {
      id: String(org.id),
      name: org.name,
      status: org.status,
      cin: org.cin_number || '',
      gstin: org.gst_number || '',
      ...details,
      admin_name: admin ? admin.full_name : details.admin_name,
      admin_email: admin ? admin.email : details.admin_email,
      admin_phone: admin ? admin.phone : details.admin_phone,
      admin_password: admin ? admin.provisioned_password : null,
      created_at: org.created_at,
      user_count: orgUsers.length,
      subscription,
    },
    admin: admin ? {
      id: String(admin.id),
      name: admin.full_name,
      email: admin.email,
      phone: admin.phone,
      role: admin.role,
      status: admin.is_active ? 'active' : 'disabled',
      created_at: admin.created_at
    } : null,
    users: orgUsers.map(u => ({
      id: String(u.id),
      email: u.email,
      role: u.role,
      name: u.full_name,
      phone: u.phone,
      status: u.is_active ? 'active' : 'disabled',
      created_at: u.created_at
    })),
    subscription,
    transactions: orgTxs.map(t => ({
      id: String(t.id),
      amount_paise: t.amount_paise,
      status: t.status,
      created_at: t.created_at
    })),
    audits: orgAudits.map(a => ({
      id: String(a.id),
      company_id: String(org.id),
      company_name: org.name,
      actor_email: 'admin',
      action: a.action,
      entity_type: a.object_type,
      entity_id: a.object_id,
      ip: '127.0.0.1',
      user_agent: 'Console',
      created_at: a.created_at
    }))
  });
});

// POST /api/superadmin/organizations
router.post('/organizations', (req, res) => {
  const {
    name,
    cin,
    gstin,
    admin_name,
    admin_email,
    admin_phone,
    initialPassword,
    subscriptionPlanId,
    plan_id,
    billingCycle,
    durationMonths,
    startDate,
    isDraft,
    initial_status,
    ...details
  } = req.body;

  const orgName = String(name || '').trim();
  const normCin = String(cin || '').trim().toUpperCase();
  const normGstin = String(gstin || '').trim().toUpperCase();
  const normAdminEmail = String(admin_email || '').trim().toLowerCase();

  if (!isDraft && (!orgName || !normCin || !normGstin || !normAdminEmail)) {
    return res.status(400).json({ detail: 'Required fields missing: name, cin, gstin, admin_email' });
  }
  if (!orgName) {
    return res.status(400).json({ detail: 'Company name is required.' });
  }
  if (normCin && !CIN_RE.test(normCin)) {
    return res.status(400).json({ detail: 'CIN must be a valid 21-character corporate identification number.' });
  }
  if (normGstin && !GSTIN_RE.test(normGstin)) {
    return res.status(400).json({ detail: 'GSTIN must be a valid 15-character GST number.' });
  }

  if (normCin) {
    const dupCin = db.prepare('SELECT id FROM organizations WHERE UPPER(cin_number) = ?').get(normCin);
    if (dupCin) return res.status(400).json({ detail: 'An organization with this CIN is already registered.' });
  }
  if (normGstin) {
    const dupGstin = db.prepare('SELECT id FROM organizations WHERE UPPER(gst_number) = ?').get(normGstin);
    if (dupGstin) return res.status(400).json({ detail: 'An organization with this GSTIN is already registered.' });
  }
  if (normAdminEmail) {
    const dupUser = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normAdminEmail);
    if (dupUser) return res.status(400).json({ detail: 'A user with this admin email already exists.' });
  }

  const chosenPlanId = String(subscriptionPlanId || plan_id || 'poc');
  const plans = listRecords(0, 'plans');
  const planObj = plans.find(p => p.id === chosenPlanId || p.code === chosenPlanId) || plans[0] || {
    id: 'poc',
    code: 'PoC',
    name: 'Proof of Concept',
    monthly_price_paise: 9900,
    annual_price_paise: 99000,
    grace_period_days: 7,
    max_users: 5,
    max_transaction_limit_paise: 10000000,
    features: ['core_wallet', 'basic_reports']
  };

  const orgStatus = isDraft ? 'pending' : (initial_status || 'active');
  const result = db.prepare(`
    INSERT INTO organizations (name, cin_number, gst_number, plan, status, created_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `).run(orgName, normCin, normGstin, planObj.code || 'PoC', orgStatus);

  const orgId = result.lastInsertRowid;
  putRecord(0, 'organization_details', String(orgId), {
    ...details,
    admin_name: admin_name || 'Admin',
    admin_email: normAdminEmail,
    admin_phone: admin_phone || ''
  });

  // Save subscription record
  const start = startDate ? new Date(startDate) : new Date();
  const months = Number(durationMonths) || 1;
  const expiry = new Date(start.getTime() + months * 30 * 86400000);
  const subRecord = {
    id: String(orgId),
    plan_id: planObj.id,
    plan_name: planObj.name,
    plan_code: planObj.code,
    billing_cycle: billingCycle || 'monthly',
    start_date: Number.isNaN(start.getTime()) ? new Date().toISOString() : start.toISOString(),
    expiry_date: Number.isNaN(expiry.getTime()) ? new Date(Date.now() + 30 * 86400000).toISOString() : expiry.toISOString(),
    grace_period_days: planObj.grace_period_days || 7,
    amount_paise: (billingCycle === 'annual' ? planObj.annual_price_paise : planObj.monthly_price_paise) || 0,
    max_users: planObj.max_users || 50,
    max_transaction_limit_paise: planObj.max_transaction_limit_paise || 10000000,
    features_json: JSON.stringify(planObj.features || []),
    status: orgStatus === 'active' ? 'active' : 'trial',
    auto_renew: true,
    created_at: new Date().toISOString()
  };
  putRecord(0, 'subscriptions', String(orgId), subRecord);

  // Create admin user if email provided
  let adminUserId = null;
  let tempPassword = null;
  if (normAdminEmail) {
    tempPassword = initialPassword && String(initialPassword).length >= 10
      ? String(initialPassword)
      : `Vault@${crypto.randomBytes(4).toString('hex')}`;
    const hash = bcrypt.hashSync(tempPassword, 10);
    const userRes = db.prepare(`
      INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone)
      VALUES (?, ?, ?, ?, 'org_admin', ?, ?)
    `).run(normAdminEmail, admin_name || 'Admin', hash, tempPassword, orgId, admin_phone || '');
    adminUserId = String(userRes.lastInsertRowid);
  }

  db.prepare(`
    INSERT INTO audit_events (organization_id, actor_id, action, object_type, object_id, details)
    VALUES (?, ?, 'organization.onboarded', 'organization', ?, ?)
  `).run(orgId, req.user.id, String(orgId), JSON.stringify({ name: orgName }));

  const orgRow = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);

  res.json({
    ok: true,
    organization: {
      id: String(orgRow.id),
      name: orgRow.name,
      status: orgRow.status,
      cin: orgRow.cin_number || '',
      gstin: orgRow.gst_number || '',
      ...details,
      admin_name: admin_name || 'Admin',
      admin_email: normAdminEmail,
      admin_phone: admin_phone || '',
      created_at: orgRow.created_at,
      subscription: subRecord
    },
    adminUserId,
    tempPassword
  });
});

// PUT /api/superadmin/organizations/:id
router.put('/organizations/:id', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ detail: 'Organization not found' });

  const { name, cin, gstin, status, ...details } = req.body;
  if (name) org.name = name;
  if (cin) org.cin_number = cin.toUpperCase();
  if (gstin) org.gst_number = gstin.toUpperCase();
  if (status) org.status = status;

  db.prepare('UPDATE organizations SET name = ?, cin_number = ?, gst_number = ?, status = ? WHERE id = ?')
    .run(org.name, org.cin_number, org.gst_number, org.status, org.id);

  const mergedDetails = { ...(getRecord(0, 'organization_details', String(org.id)) || {}), ...details };
  putRecord(0, 'organization_details', String(org.id), mergedDetails);

  res.json({
    ok: true,
    organization: {
      id: String(org.id),
      name: org.name,
      status: org.status,
      cin: org.cin_number || '',
      gstin: org.gst_number || '',
      ...mergedDetails,
      created_at: org.created_at
    }
  });
});

// POST /api/superadmin/organizations/:id/status
router.post('/organizations/:id/status', (req, res) => {
  const { status, remarks, suspensionReason, reason } = req.body;
  db.prepare('UPDATE organizations SET status = ? WHERE id = ?').run(status, req.params.id);
  const details = getRecord(0, 'organization_details', String(req.params.id)) || {};
  if (remarks !== undefined) details.internal_remarks = remarks;
  if (suspensionReason !== undefined || reason !== undefined) {
    details.suspension_reason = suspensionReason || reason;
  }
  putRecord(0, 'organization_details', String(req.params.id), details);

  res.json({ ok: true, status });
});

// GET /api/superadmin/plans
router.get('/plans', (req, res) => {
  const plans = listRecords(0, 'plans');
  res.json({ plans });
});

// POST /api/superadmin/plans
router.post('/plans', (req, res) => {
  const plan = req.body;
  const id = String(plan.id || plan.code || crypto.randomUUID().slice(0, 8)).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const saved = putRecord(0, 'plans', id, {
    ...plan,
    id,
    created_at: new Date().toISOString()
  });
  res.json({ ok: true, plan: saved });
});

// PUT /api/superadmin/plans/:id
router.put('/plans/:id', (req, res) => {
  const saved = putRecord(0, 'plans', req.params.id, { ...req.body, id: req.params.id });
  res.json({ ok: true, plan: saved });
});

// GET /api/superadmin/subscriptions
router.get('/subscriptions', (req, res) => {
  const orgs = db.prepare('SELECT * FROM organizations').all();
  const subscriptions = orgs.map(org => {
    const sub = buildSubscriptionForOrg(org);
    const expiryMs = new Date(sub.expiry_date).getTime();
    const daysRemaining = Number.isNaN(expiryMs) ? 30 : Math.ceil((expiryMs - Date.now()) / 86400000);
    return {
      ...sub,
      company_id: String(org.id),
      company_name: org.name,
      auto_renew: sub.auto_renew !== false,
      created_at: sub.created_at || org.created_at,
      days_remaining: daysRemaining
    };
  });
  res.json({ subscriptions });
});

// POST /api/superadmin/subscriptions/:id/renew
router.post('/subscriptions/:id/renew', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ detail: 'Organization not found' });
  const months = Number(req.body.durationMonths) || 1;
  const sub = buildSubscriptionForOrg(org);
  const base = Math.max(Date.now(), new Date(sub.expiry_date).getTime() || Date.now());
  const nextExpiry = new Date(base + months * 30 * 86400000).toISOString();
  const updated = putRecord(0, 'subscriptions', String(org.id), { ...sub, expiry_date: nextExpiry, status: 'active' });
  res.json({ ok: true, subscription: { ...updated, company_id: String(org.id), company_name: org.name } });
});

// POST /api/superadmin/subscriptions/:id/change-plan
router.post('/subscriptions/:id/change-plan', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ detail: 'Organization not found' });
  const { planId, billingCycle } = req.body;
  const plans = listRecords(0, 'plans');
  const planObj = plans.find(p => p.id === planId || p.code === planId);
  if (!planObj) return res.status(404).json({ detail: 'Plan not found' });

  db.prepare('UPDATE organizations SET plan = ? WHERE id = ?').run(planObj.code, org.id);
  const sub = buildSubscriptionForOrg(org);
  const updated = putRecord(0, 'subscriptions', String(org.id), {
    ...sub,
    plan_id: planObj.id,
    plan_name: planObj.name,
    plan_code: planObj.code,
    billing_cycle: billingCycle || 'monthly',
    max_users: planObj.max_users,
    max_transaction_limit_paise: planObj.max_transaction_limit_paise,
    features_json: JSON.stringify(planObj.features || [])
  });
  res.json({ ok: true, subscription: { ...updated, company_id: String(org.id), company_name: org.name } });
});

// GET /api/superadmin/admins
router.get('/admins', (req, res) => {
  const admins = db.prepare(`
    SELECT u.id, u.email, u.full_name as name, u.phone, u.role, u.is_active, u.created_at, u.provisioned_password,
           o.id as company_id, o.name as company_name
    FROM users u
    JOIN organizations o ON u.organization_id = o.id
    WHERE u.role = 'org_admin'
  `).all();

  const formatted = admins.map(a => ({
    id: String(a.id),
    email: a.email,
    name: a.name,
    phone: a.phone,
    company_id: String(a.company_id),
    company_name: a.company_name,
    role: a.role,
    status: a.is_active ? 'active' : 'disabled',
    email_verified_at: a.created_at,
    created_at: a.created_at,
    password: a.provisioned_password
  }));

  res.json({ admins: formatted });
});

// POST /api/superadmin/admins/:id/reset-password
router.post('/admins/:id/reset-password', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ detail: 'Admin user not found' });
  const tempPass = `Vault@${crypto.randomBytes(4).toString('hex')}`;
  const hash = bcrypt.hashSync(tempPass, 10);
  db.prepare('UPDATE users SET password_hash = ?, provisioned_password = ? WHERE id = ?').run(hash, tempPass, user.id);
  res.json({ ok: true, temporaryPassword: tempPass });
});

// POST /api/superadmin/admins/:id/toggle-status
router.post('/admins/:id/toggle-status', (req, res) => {
  const status = req.body.status === 'disabled' ? 'disabled' : 'active';
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(status === 'active' ? 1 : 0, req.params.id);
  res.json({ ok: true, status });
});

// GET /api/superadmin/audit
router.get('/audit', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT 100').all();
  res.json({
    logs: rows.map(r => ({
      id: String(r.id),
      company_id: r.organization_id ? String(r.organization_id) : null,
      company_name: 'System',
      actor_email: 'admin',
      action: r.action,
      entity_type: r.object_type,
      entity_id: r.object_id,
      ip: '127.0.0.1',
      user_agent: 'Console',
      created_at: r.created_at
    }))
  });
});

// GET /api/superadmin/audit/export
router.get('/audit/export', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT 500').all();
  const header = 'id,organization_id,action,object_type,object_id,created_at';
  const lines = rows.map(r => `${r.id},${r.organization_id || ''},${r.action},${r.object_type || ''},${r.object_id || ''},${r.created_at}`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="platform-audit-log.csv"');
  res.send([header, ...lines].join('\n'));
});

// POST /api/superadmin/validate-identifiers
router.post('/validate-identifiers', (req, res) => {
  const cin = String(req.body.cin || '').trim().toUpperCase();
  const gstin = String(req.body.gstin || '').trim().toUpperCase();
  const companyId = req.body.companyId ? Number(req.body.companyId) : null;

  let cinResult = { valid: true };
  if (cin) {
    if (!CIN_RE.test(cin)) {
      cinResult = { valid: false, error: 'CIN must be a valid 21-character identifier (e.g. U72200TG2020PTC123456).' };
    } else {
      const existingCin = companyId
        ? db.prepare('SELECT id FROM organizations WHERE UPPER(cin_number) = ? AND id != ?').get(cin, companyId)
        : db.prepare('SELECT id FROM organizations WHERE UPPER(cin_number) = ?').get(cin);
      if (existingCin) {
        cinResult = { valid: false, duplicate: true, error: 'This CIN is already registered to another organization.' };
      }
    }
  }

  let gstResult = { valid: true };
  if (gstin) {
    if (!GSTIN_RE.test(gstin)) {
      gstResult = { valid: false, error: 'GSTIN must be a valid 15-character GST number (e.g. 29ABCDE1234F1Z5).' };
    } else {
      const existingGst = companyId
        ? db.prepare('SELECT id FROM organizations WHERE UPPER(gst_number) = ? AND id != ?').get(gstin, companyId)
        : db.prepare('SELECT id FROM organizations WHERE UPPER(gst_number) = ?').get(gstin);
      if (existingGst) {
        gstResult = { valid: false, duplicate: true, error: 'This GSTIN is already registered to another organization.' };
      }
    }
  }

  res.json({ cin: cinResult, gstin: gstResult });
});

module.exports = router;
