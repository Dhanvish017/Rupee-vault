const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

// Helper to get org record
function getOrgRecord(orgId, collection, recordId) {
  const row = db.prepare('SELECT data FROM new_ui_records WHERE organization_id = ? AND collection = ? AND record_id = ?')
    .get(orgId, collection, recordId);
  return row ? JSON.parse(row.data) : null;
}

// GET /api/organization/profile
router.get('/profile', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
  const details = getOrgRecord(orgId, 'org_profile', 'profile') || {};
  const approvalRules = getOrgRecord(orgId, 'approval_rules', 'default') || {
    thresholdPaise: 10000000,
    alwaysApprovalCategories: ['salary', 'security agency'],
    requiredApprovers: 1
  };

  res.json({
    organization: {
      id: String(org.id),
      name: org.name,
      status: org.status,
      cin: org.cin_number,
      gstin: org.gst_number,
      ...details
    },
    subscription: {
      plan_name: org.plan || 'PoC',
      plan_code: org.plan || 'PoC',
      status: 'active',
      billing_cycle: 'monthly',
      expiry_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      max_users: 50
    },
    approvalRules
  });
});

// PUT /api/organization/profile
router.put('/profile', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, ...details } = req.body;
  if (name) {
    db.prepare('UPDATE organizations SET name = ? WHERE id = ?').run(name, orgId);
  }
  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'org_profile', 'profile', ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `).run(orgId, JSON.stringify(details));

  res.json({ success: true, message: 'Organization profile updated' });
});

// GET /api/organization/dashboard
router.get('/dashboard', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const empCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE organization_id = ? AND role = 'employee'").get(orgId).count;
  const finCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE organization_id = ? AND role = 'finance'").get(orgId).count;
  const depts = db.prepare('SELECT * FROM departments WHERE organization_id = ?').all(orgId);

  res.json({
    summary: {
      totalEmployees: empCount,
      financeTeamCount: finCount,
      totalDepartments: depts.length,
      verifiedVendors: 4,
      enabledServices: 6,
      totalFundsPaise: 100000000,
      availablePaise: 75000000,
      allocatedPaise: 25000000,
      reservedPaise: 5000000,
      totalExpensesPaise: 12500000
    },
    departments: depts.map(d => ({
      id: String(d.id),
      name: d.name,
      code: d.code,
      description: d.description,
      budget_paise: d.budget_paise,
      status: d.status,
      member_count: 5,
      allocated_paise: 10000000,
      created_at: d.created_at
    })),
    recentActivities: [
      { id: '1', action: 'policy.created', title: 'New Travel Policy created', time: '1 hour ago' }
    ],
    monthlyData: [
      { month: 'Sep', funds: 1000000, expenses: 200000 },
      { month: 'Oct', funds: 1000000, expenses: 350000 },
      { month: 'Nov', funds: 1000000, expenses: 125000 }
    ]
  });
});

// GET /api/organization/departments
router.get('/departments', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const rows = db.prepare('SELECT * FROM departments WHERE organization_id = ?').all(orgId);
  res.json({
    departments: rows.map(r => ({
      id: String(r.id),
      name: r.name,
      code: r.code,
      description: r.description,
      budget_paise: r.budget_paise,
      status: r.status,
      member_count: 5,
      allocated_paise: r.budget_paise,
      created_at: r.created_at
    }))
  });
});

// POST /api/organization/departments
router.post('/departments', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, code, description, budget_paise } = req.body;
  const result = db.prepare(`
    INSERT INTO departments (organization_id, name, code, description, budget_paise, status)
    VALUES (?, ?, ?, ?, ?, 'active')
  `).run(orgId, name, code.toUpperCase(), description || '', budget_paise || 0);

  res.json({ success: true, id: String(result.lastInsertRowid), message: 'Department created' });
});

// DELETE /api/organization/departments/:id
router.delete('/departments/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  db.prepare('DELETE FROM departments WHERE organization_id = ? AND id = ?').run(orgId, req.params.id);
  res.json({ success: true, message: 'Department deleted' });
});

// GET /api/organization/employees
router.get('/employees', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const users = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'employee'").all(orgId);

  res.json({
    employees: users.map(u => ({
      id: String(u.id),
      employee_id: `EMP-${u.id.toString().padStart(4, '0')}`,
      name: u.full_name,
      email: u.email,
      phone: u.phone || '+91-9876543210',
      department_name: u.department_name || 'Engineering',
      designation: u.designation || 'Engineer',
      status: u.is_active ? 'active' : 'disabled',
      corporate_allowance_paise: 3000000,
      corporate_spent_paise: 540000,
      created_at: u.created_at
    }))
  });
});

// POST /api/organization/employees
router.post('/employees', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, email, phone, designation, department_name, password } = req.body;
  const pass = password || 'EmpDemoPass123!';
  const hash = bcrypt.hashSync(pass, 10);

  const result = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone, designation, department_name)
    VALUES (?, ?, ?, ?, 'employee', ?, ?, ?, ?)
  `).run(email.trim().toLowerCase(), name, hash, pass, orgId, phone, designation, department_name);

  res.json({ success: true, id: String(result.lastInsertRowid), message: 'Employee added successfully' });
});

// PUT /api/organization/employees/:id
router.put('/employees/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, phone, designation, department_name } = req.body;
  db.prepare(`
    UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone),
                     designation = COALESCE(?, designation), department_name = COALESCE(?, department_name)
    WHERE id = ? AND organization_id = ?
  `).run(name, phone, designation, department_name, req.params.id, orgId);

  res.json({ success: true, message: 'Employee updated successfully' });
});

// PATCH /api/organization/employees/:id/status
router.patch('/employees/:id/status', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { status } = req.body;
  const active = status === 'active' ? 1 : 0;
  db.prepare('UPDATE users SET is_active = ? WHERE id = ? AND organization_id = ?').run(active, req.params.id, orgId);
  res.json({ success: true, message: `Status updated to ${status}` });
});

// GET /api/organization/finance-users
router.get('/finance-users', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const users = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'finance'").all(orgId);

  res.json({
    financeUsers: users.map(u => ({
      id: String(u.id),
      employee_id: `FIN-${u.id.toString().padStart(4, '0')}`,
      name: u.full_name,
      email: u.email,
      phone: u.phone || '+91-9876543212',
      department: 'Finance',
      designation: u.designation || 'Finance Controller',
      permissions_json: JSON.stringify(['approve_payments', 'view_reports', 'manage_budgets']),
      status: u.is_active ? 'active' : 'disabled'
    }))
  });
});

// POST /api/organization/finance-users
router.post('/finance-users', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, email, phone, designation, password } = req.body;
  const pass = password || 'FinDemoPass123!';
  const hash = bcrypt.hashSync(pass, 10);

  const result = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone, designation, department_name)
    VALUES (?, ?, ?, ?, 'finance', ?, ?, ?, 'Finance')
  `).run(email.trim().toLowerCase(), name, hash, pass, orgId, phone, designation);

  res.json({ success: true, id: String(result.lastInsertRowid), message: 'Finance user created' });
});

// PUT /api/organization/finance-users/:id
router.put('/finance-users/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, phone, designation } = req.body;
  db.prepare(`
    UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), designation = COALESCE(?, designation)
    WHERE id = ? AND organization_id = ?
  `).run(name, phone, designation, req.params.id, orgId);

  res.json({ success: true, message: 'Finance user updated' });
});

// GET /api/organization/wallet
router.get('/wallet', (req, res) => {
  res.json({
    total_allocated_paise: 100000000,
    available_balance_paise: 75000000,
    total_spent_paise: 25000000,
    reserved_paise: 5000000
  });
});

// GET /api/organization/monitoring/qr-scans
router.get('/monitoring/qr-scans', (req, res) => {
  res.json({
    scans: [
      {
        id: '1',
        employee_name: 'Demo Employee',
        merchant_name: 'Taj Hotel Bengaluru',
        merchant_code: 'TAJ001',
        category: 'Travel & Hospitality',
        amount_paise: 450000,
        scan_status: 'SUCCESS',
        payment_status: 'PAID',
        scanned_at: new Date().toISOString()
      }
    ]
  });
});

// GET /api/organization/monitoring/treasury-returns
router.get('/monitoring/treasury-returns', (req, res) => {
  res.json({ returns: [] });
});

// GET /api/organization/monitoring/employee-spending
router.get('/monitoring/employee-spending', (req, res) => {
  res.json({ spending: [] });
});

// GET /api/organization/merchant-codes
router.get('/merchant-codes', (req, res) => {
  res.json({
    merchants: [
      { code: 'TAJ001', name: 'Taj Hotel Bengaluru', mcc: '7011', verified: true },
      { code: 'AIR001', name: 'Air India', mcc: '4511', verified: true },
      { code: 'OLA001', name: 'Ola Cabs Corporate', mcc: '4121', verified: true }
    ]
  });
});

module.exports = router;
