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
  const orgs = db.prepare('SELECT id, name, plan, status, created_at FROM organizations ORDER BY created_at ASC').all();
  const totalOrgs = orgs.length;
  const activeOrgs = orgs.filter(o => o.status === 'active').length;
  const pendingOrgs = orgs.filter(o => o.status === 'pending' || o.status === 'under_review').length;
  const suspendedOrgs = orgs.filter(o => o.status === 'suspended').length;
  const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const txCount = db.prepare('SELECT COUNT(*) as count FROM transactions').get().count;
  const payReqCount = db.prepare("SELECT COUNT(*) as count FROM new_ui_records WHERE collection = 'payment_requests'").get().count;
  const totalTransactions = txCount + payReqCount;

  // Compute dynamic trailing 6-month onboarding series from actual organizations.created_at in SQLite
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  const monthBuckets = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const key = `${yyyy}-${mm}`;
    monthBuckets.push({
      monthKey: key,
      month: MONTH_NAMES[d.getMonth()],
      fullLabel: `${MONTH_NAMES[d.getMonth()]} ${yyyy}`,
      count: 0,
      cumulativeCount: 0
    });
  }

  const bucketByKey = new Map(monthBuckets.map(b => [b.monthKey, b]));
  for (const org of orgs) {
    const createdStr = String(org.created_at || '');
    const ym = createdStr.slice(0, 7); // e.g. '2026-12'
    if (bucketByKey.has(ym)) {
      bucketByKey.get(ym).count += 1;
    }
  }

  for (const bucket of monthBuckets) {
    bucket.cumulativeCount = orgs.filter(o => String(o.created_at || '').slice(0, 7) <= bucket.monthKey).length;
  }

  // Real plan counts from organizations table
  const planCounts = new Map([['PoC', 0], ['Starter', 0], ['Enterprise', 0]]);
  for (const org of orgs) {
    const p = org.plan || 'PoC';
    planCounts.set(p, (planCounts.get(p) || 0) + 1);
  }
  const planDistribution = Array.from(planCounts.entries()).map(([plan, count]) => ({ plan, count }));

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
      totalTransactions,
      platformActivityScore: totalOrgs > 0 ? Math.round((activeOrgs / totalOrgs) * 100) : 0
    },
    charts: {
      onboardingTrends: monthBuckets,
      activeVsSuspended: {
        active: activeOrgs,
        suspended: suspendedOrgs,
        pending: pendingOrgs,
        expired: 0
      },
      planDistribution,
      expiryTrends: [{ label: 'Next 30 Days', count: 0 }, { label: 'Next 60 Days', count: 0 }],
      organizationActivity: monthBuckets.map(b => ({ month: b.month, activeCount: activeOrgs })),
      transactionTrends: []
    },
    recentActivities: orgs.slice(-5).reverse().map((o) => ({
      id: String(o.id),
      action: 'organization.onboarded',
      title: 'Organization Registered',
      description: `${o.name} (${o.plan || 'PoC'})`,
      time: o.created_at,
      companyName: o.name
    })),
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

function parseSafeJson(str) {
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

function buildPlatformAuditLogs({ search = '', companyId = '', action = '', limit = 100 }) {
  const orgRows = db.prepare('SELECT id, name, plan, status, created_at FROM organizations').all();
  const orgById = new Map(orgRows.map((o) => [Number(o.id), o]));

  const userRows = db.prepare('SELECT id, email, role, organization_id FROM users').all();
  const userById = new Map(userRows.map((u) => [Number(u.id), u]));
  const actorByOrgRole = new Map();
  for (const u of userRows) {
    if (u.organization_id && !actorByOrgRole.has(`${u.organization_id}:${u.role}`)) {
      actorByOrgRole.set(`${u.organization_id}:${u.role}`, u.email);
    }
  }
  const superAdminUser = userRows.find((u) => u.role === 'super_admin');

  const logs = [];
  const seenOrgOnboard = new Set();

  // 1. Direct audit_events rows joined with organizations and users
  const auditRows = db.prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT 300').all();
  for (const r of auditRows) {
    const org = r.organization_id ? orgById.get(Number(r.organization_id)) : null;
    const actor = r.actor_id ? userById.get(Number(r.actor_id)) : null;
    if (r.action === 'organization.onboarded' && r.organization_id) {
      seenOrgOnboard.add(Number(r.organization_id));
    }
    logs.push({
      id: `audit_${r.id}`,
      company_id: r.organization_id ? String(r.organization_id) : null,
      company_name: org ? org.name : 'Platform Core',
      user_email: actor ? actor.email : (superAdminUser?.email || 'Super Admin'),
      actor_email: actor ? actor.email : (superAdminUser?.email || 'Super Admin'),
      action: r.action,
      entity_type: r.object_type || 'system',
      entity_id: r.object_id || '',
      after_json: r.details || '',
      ip: '127.0.0.1',
      user_agent: 'Console',
      created_at: r.created_at
    });
  }

  // 2. Include seeded/existing organizations not already in audit_events
  for (const o of orgRows) {
    if (seenOrgOnboard.has(Number(o.id))) continue;
    logs.push({
      id: `org_${o.id}`,
      company_id: String(o.id),
      company_name: o.name,
      user_email: superAdminUser?.email || 'Super Admin',
      actor_email: superAdminUser?.email || 'Super Admin',
      action: 'organization.onboarded',
      entity_type: 'organization',
      entity_id: String(o.id),
      after_json: JSON.stringify({ name: o.name, plan: o.plan || 'PoC', status: o.status }),
      ip: '127.0.0.1',
      user_agent: 'Console',
      created_at: o.created_at
    });
  }

  // 3. Corporate policies
  const policyRows = db.prepare('SELECT id, organization_id, name, policy_type, requested_amount_paise, status, created_at FROM policies').all();
  for (const p of policyRows) {
    const org = p.organization_id ? orgById.get(Number(p.organization_id)) : null;
    const actorEmail = actorByOrgRole.get(`${p.organization_id}:org_admin`) || 'Org Admin';
    logs.push({
      id: `pol_${p.id}`,
      company_id: p.organization_id ? String(p.organization_id) : null,
      company_name: org ? org.name : 'Organization',
      user_email: actorEmail,
      actor_email: actorEmail,
      action: 'policy.created',
      entity_type: 'policy',
      entity_id: `POL-${String(p.id).padStart(4, '0')}`,
      after_json: JSON.stringify({
        name: p.name,
        type: p.policy_type || 'Corporate Allowance',
        requested: `₹${Math.round((Number(p.requested_amount_paise) || 0) / 100).toLocaleString('en-IN')}`,
        status: p.status
      }),
      ip: '127.0.0.1',
      user_agent: 'Console',
      created_at: p.created_at
    });
  }

  // 4. Payment requests (bills, rent, water, vendor payments)
  const payReqRows = db.prepare("SELECT id, organization_id, record_id, data, updated_at FROM new_ui_records WHERE collection = 'payment_requests'").all();
  for (const row of payReqRows) {
    const d = parseSafeJson(row.data);
    if (!d) continue;
    const org = row.organization_id ? orgById.get(Number(row.organization_id)) : null;
    const financeEmail = actorByOrgRole.get(`${row.organization_id}:finance`) || actorByOrgRole.get(`${row.organization_id}:org_admin`) || 'Finance';
    const act =
      d.status === 'success'
        ? 'payment.paid'
        : d.status === 'rejected'
          ? 'payment.reject'
          : d.status === 'approved'
            ? 'payment.approve'
            : 'payment.create';
    logs.push({
      id: `pay_${row.id}`,
      company_id: row.organization_id ? String(row.organization_id) : null,
      company_name: org ? org.name : 'Organization',
      user_email: financeEmail,
      actor_email: financeEmail,
      action: act,
      entity_type: 'payment',
      entity_id: String(d.id || row.record_id),
      after_json: JSON.stringify({
        service: d.serviceLabel || d.serviceId,
        payee: d.payeeName,
        amount: `₹${((Number(d.totalPaise) || 0) / 100).toLocaleString('en-IN')}`,
        status: d.status,
        ...(d.gatewayPaymentId ? { paymentId: d.gatewayPaymentId } : {})
      }),
      ip: '127.0.0.1',
      user_agent: 'Checkout',
      created_at: d.updatedAt || d.createdAt || row.updated_at
    });
  }

  // 5. Payroll & RazorpayX payout events
  const payoutRows = db.prepare('SELECT id, organization_id, payroll_run_id, razorpay_payout_id, event_type, status, payload_json, created_at FROM payout_events ORDER BY id DESC LIMIT 150').all();
  for (const e of payoutRows) {
    const org = e.organization_id ? orgById.get(Number(e.organization_id)) : null;
    const financeEmail = actorByOrgRole.get(`${e.organization_id}:finance`) || 'Finance / RazorpayX';
    const payloadObj = parseSafeJson(e.payload_json) || {};
    const detailsObj = {
      status: e.status || payloadObj.status,
      ...(payloadObj.run_code ? { run: payloadObj.run_code } : {}),
      ...(payloadObj.employee_count ? { employees: payloadObj.employee_count } : {}),
      ...(payloadObj.description ? { note: payloadObj.description } : {})
    };
    logs.push({
      id: `pout_ev_${e.id}`,
      company_id: e.organization_id ? String(e.organization_id) : null,
      company_name: org ? org.name : 'Organization',
      user_email: financeEmail,
      actor_email: financeEmail,
      action: e.event_type,
      entity_type: 'payroll',
      entity_id: e.razorpay_payout_id || (e.payroll_run_id ? `RUN-${e.payroll_run_id}` : String(e.id)),
      after_json: JSON.stringify(detailsObj),
      ip: '127.0.0.1',
      user_agent: 'RazorpayX',
      created_at: e.created_at
    });
  }

  // Sort newest-first
  logs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  // Apply filters
  const q = String(search || '').trim().toLowerCase();
  const orgFilter = String(companyId || '').trim();
  const actFilter = String(action || '').trim().toLowerCase();

  const filtered = logs.filter((l) => {
    if (orgFilter && String(l.company_id || '') !== orgFilter) return false;
    if (actFilter && String(l.action || '').toLowerCase() !== actFilter) return false;
    if (q) {
      const hay = `${l.action} ${l.company_name} ${l.user_email} ${l.entity_type} ${l.entity_id} ${l.after_json}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.slice(0, Number(limit) || 100);
}

// GET /api/superadmin/audit
router.get('/audit', (req, res) => {
  const logs = buildPlatformAuditLogs({
    search: req.query.search,
    companyId: req.query.companyId,
    action: req.query.action,
    limit: req.query.limit || 100
  });
  res.json({ logs });
});

// GET /api/superadmin/audit/export
router.get('/audit/export', (req, res) => {
  const logs = buildPlatformAuditLogs({
    search: req.query.search,
    companyId: req.query.companyId,
    action: req.query.action,
    limit: req.query.limit || 500
  });
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Timestamp', 'Action', 'Organization', 'Actor Email', 'Entity Type', 'Entity ID', 'Details'].map(esc).join(',');
  const lines = logs.map((l) =>
    [l.created_at, l.action, l.company_name, l.user_email, l.entity_type, l.entity_id, l.after_json].map(esc).join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="platform-audit-log.csv"');
  res.send([header, ...lines].join('\n'));
});

// GET /api/superadmin/tickets
router.get('/tickets', (req, res) => {
  const rows = db.prepare(`
    SELECT r.id AS row_id, r.organization_id, r.record_id, r.data, r.created_at, r.updated_at,
           o.name AS organization_name
    FROM new_ui_records r
    LEFT JOIN organizations o ON o.id = r.organization_id
    WHERE r.collection = 'support_tickets'
    ORDER BY r.updated_at DESC, r.id DESC
  `).all();

  const allTickets = [];
  for (const row of rows) {
    const d = parseSafeJson(row.data);
    if (!d) continue;
    const status = String(d.status || 'open').toLowerCase();
    const priority = String(d.priority || 'normal').toLowerCase();
    allTickets.push({
      id: d.id || row.record_id,
      ticket_number: d.ticket_number || row.record_id,
      company_id: String(row.organization_id),
      company_name: row.organization_name || `Organization #${row.organization_id}`,
      subject: d.subject || 'Support Inquiry',
      category: d.category || 'General',
      priority,
      message: d.message || '',
      status,
      user_email: d.user_email || '',
      resolution_note: d.resolution_note || '',
      resolved_by: d.resolved_by || '',
      resolved_at: d.resolved_at || null,
      created_at: d.created_at || row.created_at,
      updated_at: d.updated_at || row.updated_at
    });
  }

  const summary = {
    total: allTickets.length,
    open: allTickets.filter((t) => t.status === 'open').length,
    in_progress: allTickets.filter((t) => t.status === 'in_progress').length,
    resolved: allTickets.filter((t) => t.status === 'resolved').length
  };

  const statusFilter = String(req.query.status || '').trim().toLowerCase();
  const priorityFilter = String(req.query.priority || '').trim().toLowerCase();
  const companyFilter = String(req.query.companyId || '').trim();
  const searchQuery = String(req.query.search || '').trim().toLowerCase();

  const tickets = allTickets.filter((t) => {
    if (statusFilter && t.status !== statusFilter) return false;
    if (priorityFilter && t.priority !== priorityFilter) return false;
    if (companyFilter && t.company_id !== companyFilter) return false;
    if (searchQuery) {
      const hay = `${t.ticket_number} ${t.subject} ${t.category} ${t.message} ${t.user_email} ${t.company_name} ${t.resolution_note}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  });

  res.json({ tickets, summary });
});

function handleUpdatePlatformTicket(req, res, forcedStatus = null) {
  const ticketId = String(req.params.id || '').trim();
  if (!ticketId) {
    return res.status(400).json({ error: 'Ticket ID is required' });
  }

  const row = db.prepare(`
    SELECT r.id AS row_id, r.organization_id, r.record_id, r.data, r.created_at,
           o.name AS organization_name
    FROM new_ui_records r
    LEFT JOIN organizations o ON o.id = r.organization_id
    WHERE r.collection = 'support_tickets' AND r.record_id = ?
  `).get(ticketId);

  if (!row) {
    return res.status(404).json({ error: 'Support ticket not found' });
  }

  const existing = parseSafeJson(row.data) || {};
  const rawStatus = forcedStatus || req.body.status || existing.status || 'open';
  const nextStatus = String(rawStatus).trim().toLowerCase();
  if (!['open', 'in_progress', 'resolved'].includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid status. Expected open, in_progress, or resolved.' });
  }

  const hasResolutionNoteField = Object.prototype.hasOwnProperty.call(req.body || {}, 'resolution_note');
  const nextResolutionNote = hasResolutionNoteField
    ? String(req.body.resolution_note || '').trim()
    : String(existing.resolution_note || '').trim();

  if (nextStatus === 'resolved' && !nextResolutionNote) {
    return res.status(400).json({ error: 'Please provide a resolution note when marking a ticket resolved.' });
  }

  const nowIso = new Date().toISOString();
  const updatedData = {
    ...existing,
    id: existing.id || row.record_id,
    ticket_number: existing.ticket_number || row.record_id,
    status: nextStatus,
    resolution_note: nextResolutionNote,
    resolved_by: nextStatus === 'resolved' ? req.user.email : (nextStatus === 'in_progress' ? req.user.email : ''),
    resolved_at: nextStatus === 'resolved' ? (existing.resolved_at || nowIso) : null,
    updated_at: nowIso
  };

  db.prepare(`
    UPDATE new_ui_records
    SET data = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(JSON.stringify(updatedData), row.row_id);

  db.prepare(`
    INSERT INTO audit_events (organization_id, actor_id, action, object_type, object_id, details)
    VALUES (?, ?, ?, 'support_ticket', ?, ?)
  `).run(
    row.organization_id,
    req.user.id || null,
    nextStatus === 'resolved' ? 'ticket.resolved' : 'ticket.updated',
    row.record_id,
    JSON.stringify({
      subject: updatedData.subject || 'Support Inquiry',
      status: nextStatus,
      resolution_note: nextResolutionNote
    })
  );

  const targetUser = updatedData.user_email
    ? db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(updatedData.user_email)
    : db.prepare("SELECT id FROM users WHERE organization_id = ? AND role = 'org_admin' LIMIT 1").get(row.organization_id);

  if (targetUser) {
    db.prepare(`
      INSERT INTO notifications (user_id, title, message, type)
      VALUES (?, ?, ?, ?)
    `).run(
      targetUser.id,
      `Support Ticket ${updatedData.ticket_number} ${nextStatus === 'resolved' ? 'Resolved' : 'Updated'}`,
      nextResolutionNote || `Ticket status changed to ${nextStatus.replace('_', ' ')}`,
      nextStatus === 'resolved' ? 'success' : 'info'
    );
  }

  return res.json({
    success: true,
    ticket: {
      id: updatedData.id,
      ticket_number: updatedData.ticket_number,
      company_id: String(row.organization_id),
      company_name: row.organization_name || `Organization #${row.organization_id}`,
      subject: updatedData.subject || 'Support Inquiry',
      category: updatedData.category || 'General',
      priority: String(updatedData.priority || 'normal').toLowerCase(),
      message: updatedData.message || '',
      status: updatedData.status,
      user_email: updatedData.user_email || '',
      resolution_note: updatedData.resolution_note || '',
      resolved_by: updatedData.resolved_by || '',
      resolved_at: updatedData.resolved_at || null,
      created_at: updatedData.created_at || row.created_at,
      updated_at: updatedData.updated_at
    }
  });
}

// PATCH /api/superadmin/tickets/:id
router.patch('/tickets/:id', (req, res) => {
  return handleUpdatePlatformTicket(req, res, null);
});

// POST /api/superadmin/tickets/:id/resolve
router.post('/tickets/:id/resolve', (req, res) => {
  return handleUpdatePlatformTicket(req, res, 'resolved');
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
