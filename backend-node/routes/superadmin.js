const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { authenticate, requireRoles } = require('../middleware/auth');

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

// GET /api/superadmin/organizations/:id
router.get('/organizations/:id', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id);
  if (!org) return res.status(404).json({ detail: 'Organization not found' });

  const admin = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'org_admin'").get(org.id);
  const details = getRecord(0, 'organization_details', String(org.id)) || {};

  res.json({
    ok: true,
    organization: {
      id: String(org.id),
      name: org.name,
      status: org.status,
      cin: org.cin_number || '',
      gstin: org.gst_number || '',
      ...details,
      created_at: org.created_at
    },
    admin: admin ? {
      id: String(admin.id),
      name: admin.full_name,
      email: admin.email,
      phone: admin.phone,
      role: admin.role,
      status: admin.is_active ? 'active' : 'disabled',
      created_at: admin.created_at
    } : null
  });
});

// POST /api/superadmin/organizations
router.post('/organizations', (req, res) => {
  const { name, cin, gstin, admin_name, admin_email, admin_phone, plan_id, initial_status, ...details } = req.body;
  if (!name || !cin || !gstin || !admin_email) {
    return res.status(400).json({ detail: 'Required fields missing: name, cin, gstin, admin_email' });
  }

  const result = db.prepare(`
    INSERT INTO organizations (name, cin_number, gst_number, plan, status, created_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `).run(name, cin.toUpperCase(), gstin.toUpperCase(), plan_id || 'PoC', initial_status || 'active');

  const orgId = result.lastInsertRowid;
  putRecord(0, 'organization_details', String(orgId), { ...details, admin_name, admin_email, admin_phone });

  // Create admin user
  const tempPassword = 'TempPass123!';
  const hash = bcrypt.hashSync(tempPassword, 10);
  db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone)
    VALUES (?, ?, ?, ?, 'org_admin', ?, ?)
  `).run(admin_email.trim().toLowerCase(), admin_name || 'Admin', hash, tempPassword, orgId, admin_phone);

  res.json({
    success: true,
    organization_id: String(orgId),
    admin_password: tempPassword,
    message: 'Organization onboarded successfully'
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

  putRecord(0, 'organization_details', String(org.id), details);
  res.json({ success: true, message: 'Organization updated successfully' });
});

// POST /api/superadmin/organizations/:id/status
router.post('/organizations/:id/status', (req, res) => {
  const { status, remarks, reason } = req.body;
  db.prepare('UPDATE organizations SET status = ? WHERE id = ?').run(status, req.params.id);
  const details = getRecord(0, 'organization_details', String(req.params.id)) || {};
  if (remarks) details.internal_remarks = remarks;
  if (reason) details.suspension_reason = reason;
  putRecord(0, 'organization_details', String(req.params.id), details);

  res.json({ success: true, message: `Status changed to ${status}` });
});

// GET /api/superadmin/plans
router.get('/plans', (req, res) => {
  const plans = listRecords(0, 'plans');
  res.json({ plans });
});

// GET /api/superadmin/subscriptions
router.get('/subscriptions', (req, res) => {
  const orgs = db.prepare('SELECT * FROM organizations').all();
  const subscriptions = orgs.map(org => ({
    id: String(org.id),
    company_id: String(org.id),
    company_name: org.name,
    plan_id: org.plan ? org.plan.toLowerCase() : 'poc',
    plan_name: org.plan || 'Proof of Concept',
    billing_cycle: 'monthly',
    start_date: org.created_at,
    expiry_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    grace_period_days: 7,
    auto_renew: true,
    status: org.status === 'active' ? 'active' : org.status,
    created_at: org.created_at,
    days_remaining: 30
  }));
  res.json({ subscriptions });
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

// POST /api/superadmin/validate-identifiers
router.post('/validate-identifiers', (req, res) => {
  res.json({ valid: true });
});

module.exports = router;
