const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');
const { upsertEmployeeBeneficiary, serializeBeneficiary, syncOrgEmployees } = require('../services/employeeSync');
const { registerBeneficiaryInRazorpayX } = require('./payroll');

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
  syncOrgEmployees(orgId);
  const users = db.prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'employee'").all(orgId);
  const benRows = db.prepare('SELECT * FROM employee_beneficiaries WHERE organization_id = ?').all(orgId);
  const benByEmail = new Map(benRows.map((b) => [String(b.email).toLowerCase(), serializeBeneficiary(b)]));

  res.json({
    employees: users.map(u => {
      const ben = benByEmail.get(String(u.email).toLowerCase()) || null;
      return {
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
        created_at: u.created_at,
        beneficiary_id: ben ? ben.id : null,
        salary_paise: ben ? ben.salary_paise : 0,
        account_number_masked: ben ? ben.account_number_masked : '',
        ifsc_code: ben ? ben.ifsc_code : '',
        bank_name: ben ? ben.bank_name : '',
        razorpay_contact_id: ben ? ben.razorpay_contact_id : null,
        razorpay_fund_account_id: ben ? ben.razorpay_fund_account_id : null,
        registration_status: ben ? ben.registration_status : 'needs_bank_details',
        registration_error: ben ? ben.registration_error : null
      };
    })
  });
});

// POST /api/organization/employees
router.post('/employees', async (req, res) => {
  const orgId = req.user.organization_id || 1;
  const {
    name,
    email,
    phone,
    designation,
    department_name,
    password,
    employee_id,
    account_number,
    ifsc_code,
    bank_name,
    account_holder_name,
    register_beneficiary
  } = req.body;

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !name) {
    return res.status(400).json({ detail: 'Name and email are required.' });
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existingUser) {
    return res.status(409).json({ detail: `An account with email ${cleanEmail} already exists.` });
  }

  const pass = password || 'EmpDemoPass123!';
  const hash = bcrypt.hashSync(pass, 10);

  const result = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone, designation, department_name)
    VALUES (?, ?, ?, ?, 'employee', ?, ?, ?, ?)
  `).run(cleanEmail, name, hash, pass, orgId, phone, designation, department_name);

  const userId = result.lastInsertRowid;
  let beneficiary = null;
  let beneficiaryError = null;

  const cleanAcct = String(account_number || '').replace(/\s+/g, '');
  const cleanIfsc = String(ifsc_code || '').trim().toUpperCase();
  const cleanBank = String(bank_name || '').trim();

  if (cleanAcct && cleanIfsc && cleanBank) {
    try {
      beneficiary = upsertEmployeeBeneficiary(orgId, {
        user_id: userId,
        serial_no: employee_id || `EMP-${String(userId).padStart(4, '0')}`,
        full_name: name,
        email: cleanEmail,
        phone,
        department: department_name,
        designation,
        account_holder_name: account_holder_name || name,
        account_number: cleanAcct,
        ifsc_code: cleanIfsc,
        bank_name: cleanBank
      });
      if (register_beneficiary) {
        const reg = await registerBeneficiaryInRazorpayX(orgId, beneficiary.id);
        beneficiary = reg.beneficiary;
      }
    } catch (err) {
      beneficiaryError = err.message;
    }
  }

  res.json({
    success: true,
    id: String(userId),
    message: beneficiaryError
      ? `Employee created, but RazorpayX registration note: ${beneficiaryError}`
      : 'Employee added successfully',
    beneficiary
  });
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
    wallet: {
      total_funds_paise: 100000000,
      available_paise: 75000000,
      allocated_paise: 25000000,
      reserved_paise: 5000000,
      total_allocated_paise: 100000000,
      available_balance_paise: 75000000,
      total_spent_paise: 25000000
    },
    ledger: []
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
  const orgId = req.user.organization_id || 1;
  const merchantRows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'merchants' ORDER BY id DESC").all(orgId);
  const vendorRows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'vendors' ORDER BY id DESC").all(orgId);

  const byCode = new Map();
  const seenEmails = new Set();

  for (const r of merchantRows) {
    const m = JSON.parse(r.data);
    const code = String(m.merchant_code || m.code || r.record_id).toUpperCase();
    byCode.set(code, {
      id: String(m.id || r.record_id),
      vendor_id: m.vendor_id,
      vendor_name: m.vendor_name,
      merchant_name: m.merchant_name || m.name || code,
      merchant_code: code,
      category: m.category || 'General',
      address: m.address,
      verification_status: m.verification_status || 'verified',
      created_at: m.created_at || r.created_at
    });
  }

  for (const r of vendorRows) {
    const v = JSON.parse(r.data);
    if (v.email) seenEmails.add(String(v.email).trim().toLowerCase());
    const code = String(v.vendor_code || v.merchant_code || r.record_id).toUpperCase();
    if (!byCode.has(code)) {
      byCode.set(code, {
        id: String(v.id || r.record_id),
        vendor_id: String(v.id || r.record_id),
        vendor_name: v.name,
        merchant_name: v.name || code,
        merchant_code: code,
        category: v.category || 'Vendor',
        address: v.address,
        verification_status: v.status === 'suspended' || v.status === 'rejected' ? 'rejected' : 'verified',
        created_at: v.created_at || r.created_at
      });
    }
  }

  // Also include any vendor user accounts that do not yet have a directory entry
  const vendorUsers = db.prepare("SELECT id, full_name, email, designation, is_active, created_at FROM users WHERE organization_id = ? AND role = 'vendor'").all(orgId);
  for (const vu of vendorUsers) {
    const email = String(vu.email || '').trim().toLowerCase();
    if (seenEmails.has(email)) continue;
    const code = `VEND-${vu.id}`;
    if (!byCode.has(code)) {
      byCode.set(code, {
        id: code,
        vendor_id: String(vu.id),
        vendor_name: vu.full_name,
        merchant_name: vu.full_name || vu.email,
        merchant_code: code,
        category: vu.designation || 'Vendor',
        verification_status: vu.is_active ? 'verified' : 'rejected',
        created_at: vu.created_at
      });
    }
  }

  if (orgId === 1) {
    const defaults = [
      { id: 'TAJ001', merchant_code: 'TAJ001', merchant_name: 'Taj Hotel Bengaluru', category: 'Hotel', verification_status: 'verified', created_at: new Date().toISOString() },
      { id: 'AIR001', merchant_code: 'AIR001', merchant_name: 'Air India', category: 'Airline', verification_status: 'verified', created_at: new Date().toISOString() },
      { id: 'OLA001', merchant_code: 'OLA001', merchant_name: 'Ola Cabs Corporate', category: 'Cab', verification_status: 'verified', created_at: new Date().toISOString() }
    ];
    for (const d of defaults) {
      if (!byCode.has(d.merchant_code)) byCode.set(d.merchant_code, d);
    }
  }

  res.json({
    merchants: Array.from(byCode.values())
  });
});

// GET /api/organization/policies
router.get('/policies', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const rows = db.prepare("SELECT record_id, data, created_at, updated_at FROM new_ui_records WHERE organization_id = ? AND collection = 'corporate_policies' ORDER BY id DESC").all(orgId);
  const policies = rows.map(r => ({
    id: r.record_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
    ...JSON.parse(r.data)
  }));
  res.json({ policies });
});

// POST /api/organization/policies
router.post('/policies', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const body = req.body || {};
  const policyId = `POL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const status = body.is_draft ? 'DRAFT' : 'PENDING_FINANCE_APPROVAL';
  const now = new Date().toISOString();

  const employees = Array.isArray(body.employees) ? body.employees : [];
  const merchants = Array.isArray(body.merchants) ? body.merchants : [];

  const policy = {
    id: policyId,
    policy_name: String(body.policy_name || 'Corporate Allowance Policy').trim(),
    description: String(body.description || '').trim(),
    policy_type: String(body.policy_type || 'Corporate Allowance'),
    currency: body.currency || 'INR',
    requested_amount_paise: Number(body.requested_amount_paise) || 0,
    approved_amount_paise: 0,
    allocated_amount_paise: 0,
    used_amount_paise: 0,
    validity_option: body.validity_option || '14 Days',
    start_date: body.start_date || now.slice(0, 10),
    end_date: body.end_date || now.slice(0, 10),
    expiry_date: body.expiry_date || body.end_date || now.slice(0, 10),
    daily_spending_limit_paise: Number(body.daily_spending_limit_paise) || 1000000,
    per_tx_limit_paise: Number(body.per_tx_limit_paise) || 1500000,
    status,
    employee_count: employees.length || (Array.isArray(body.employee_ids) ? body.employee_ids.length : 0),
    merchant_count: merchants.length || (Array.isArray(body.merchant_codes) ? body.merchant_codes.length : 0),
    employees,
    merchants,
    employee_ids: body.employee_ids || [],
    merchant_codes: body.merchant_codes || [],
    created_by: req.user.email,
    submitted_by: req.user.email,
    submitted_at: now,
    timeline: [
      {
        id: crypto.randomUUID().slice(0, 8),
        event: body.is_draft ? 'POLICY_DRAFTED' : 'POLICY_SUBMITTED',
        actor: req.user.email,
        comments: body.is_draft ? 'Saved as draft' : 'Submitted for Finance authorization',
        created_at: now
      }
    ]
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'corporate_policies', ?, ?, datetime('now'))
  `).run(orgId, policyId, JSON.stringify(policy));

  res.json({
    success: true,
    policyId,
    status,
    message: body.is_draft ? 'Draft policy saved' : 'Policy submitted for Finance approval'
  });
});

// GET /api/organization/policies/:id/timeline
router.get('/policies/:id/timeline', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const data = getOrgRecord(orgId, 'corporate_policies', req.params.id);
  if (!data) return res.status(404).json({ detail: 'Policy not found' });

  res.json({
    policy: data,
    employees: data.employees || [],
    merchants: data.merchants || [],
    timeline: data.timeline || []
  });
});

// POST /api/organization/policies/:id/approve
router.post('/policies/:id/approve', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const data = getOrgRecord(orgId, 'corporate_policies', req.params.id);
  if (!data) return res.status(404).json({ detail: 'Policy not found' });

  const now = new Date().toISOString();
  const ref = `ALLOC-${Date.now().toString(36).toUpperCase()}`;
  data.status = 'FUNDS_ALLOCATED';
  data.approved_amount_paise = data.requested_amount_paise;
  data.allocated_amount_paise = data.requested_amount_paise;
  data.reviewed_by = req.user.email;
  data.reviewed_at = now;
  data.allocation_reference = ref;
  data.finance_comments = req.body.comments || '';
  data.timeline = [
    ...(data.timeline || []),
    {
      id: crypto.randomUUID().slice(0, 8),
      event: 'FINANCE_APPROVED',
      actor: req.user.email,
      comments: req.body.comments || 'Approved and funds allocated',
      created_at: now
    }
  ];

  db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE organization_id = ? AND collection = 'corporate_policies' AND record_id = ?")
    .run(JSON.stringify(data), orgId, req.params.id);

  // Also insert into SQLite policies table for assigned employees
  const empEmails = (data.employees || []).map(e => String(e.email || '').toLowerCase()).filter(Boolean);
  for (const email of empEmails) {
    const empUser = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND organization_id = ?').get(email, orgId);
    if (empUser) {
      db.prepare(`
        INSERT INTO policies (
          organization_id, employee_id, name, description, policy_type,
          requested_amount_paise, approved_amount_paise, allocated_amount_paise, used_amount_paise,
          daily_spending_limit_paise, per_tx_limit_paise, start_date, end_date, expiry_date, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'active')
      `).run(
        orgId,
        empUser.id,
        data.policy_name,
        data.description || '',
        data.policy_type || 'travel',
        data.requested_amount_paise,
        data.approved_amount_paise,
        data.allocated_amount_paise,
        data.daily_spending_limit_paise || 1000000,
        data.per_tx_limit_paise || 1500000,
        data.start_date,
        data.end_date,
        data.expiry_date
      );
    }
  }

  res.json({
    success: true,
    status: data.status,
    allocationReference: ref,
    message: 'Policy approved and funds allocated'
  });
});

// POST /api/organization/policies/:id/reject
router.post('/policies/:id/reject', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const reason = String(req.body.rejection_reason || '').trim();
  if (!reason) {
    return res.status(400).json({ detail: 'Rejection reason is required.' });
  }
  const data = getOrgRecord(orgId, 'corporate_policies', req.params.id);
  if (!data) return res.status(404).json({ detail: 'Policy not found' });

  const now = new Date().toISOString();
  data.status = 'REJECTED';
  data.reviewed_by = req.user.email;
  data.reviewed_at = now;
  data.rejection_reason = reason;
  data.finance_comments = reason;
  data.timeline = [
    ...(data.timeline || []),
    {
      id: crypto.randomUUID().slice(0, 8),
      event: 'FINANCE_REJECTED',
      actor: req.user.email,
      comments: reason,
      created_at: now
    }
  ];

  db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE organization_id = ? AND collection = 'corporate_policies' AND record_id = ?")
    .run(JSON.stringify(data), orgId, req.params.id);

  res.json({
    success: true,
    status: data.status,
    message: 'Policy rejected'
  });
});

// GET /api/organization/workspace-users
router.get('/workspace-users', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const users = db.prepare('SELECT id, full_name, email, role, is_active, created_at FROM users WHERE organization_id = ? ORDER BY id DESC').all(orgId);
  res.json({
    users: users.map(u => ({
      id: u.id,
      name: u.full_name,
      email: u.email,
      role: u.role,
      status: u.is_active ? 'Active' : 'Disabled',
      created_at: u.created_at
    }))
  });
});

// GET /api/organization/vendors
router.get('/vendors', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const vendorRows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'vendors' ORDER BY id DESC").all(orgId);
  const merchantRows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'merchants' ORDER BY id DESC").all(orgId);

  const vendors = vendorRows.map(r => {
    const parsed = JSON.parse(r.data);
    return {
      id: r.record_id,
      created_at: parsed.created_at || r.created_at,
      ...parsed
    };
  });

  const merchants = merchantRows.map(r => {
    const parsed = JSON.parse(r.data);
    return {
      id: r.record_id,
      created_at: parsed.created_at || r.created_at,
      ...parsed
    };
  });

  res.json({ vendors, merchants });
});

// POST /api/organization/vendors
router.post('/vendors', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const payload = req.body || {};
  const id = crypto.randomUUID().slice(0, 12);
  const vendorCode = String(payload.vendor_code || `VEND-${id.slice(0, 6).toUpperCase()}`).trim().toUpperCase();
  const createdAt = new Date().toISOString();

  const vendorRecord = {
    id,
    vendor_code: vendorCode,
    name: String(payload.name || '').trim(),
    email: String(payload.email || '').trim().toLowerCase(),
    phone: payload.phone ? String(payload.phone).trim() : undefined,
    category: String(payload.category || 'Other').trim(),
    upi_id: payload.upi_id ? String(payload.upi_id).trim() : undefined,
    address: payload.address ? String(payload.address).trim() : undefined,
    status: payload.status || 'verified',
    created_at: createdAt
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'vendors', ?, ?, datetime('now'))
  `).run(orgId, id, JSON.stringify(vendorRecord));

  // Register merchant code(s) for QR/policy usage
  const codes = Array.isArray(payload.merchant_codes) && payload.merchant_codes.length > 0
    ? payload.merchant_codes
    : [{ name: vendorRecord.name, code: vendorCode, category: vendorRecord.category }];

  for (const m of codes) {
    const mCode = String(m.code || vendorCode).trim().toUpperCase();
    const merchantRecord = {
      id: mCode,
      vendor_id: id,
      vendor_name: vendorRecord.name,
      merchant_name: m.name || vendorRecord.name,
      merchant_code: mCode,
      category: m.category || vendorRecord.category,
      address: vendorRecord.address,
      verification_status: 'verified',
      created_at: createdAt
    };
    db.prepare(`
      INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
      VALUES (?, 'merchants', ?, ?, datetime('now'))
      ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
    `).run(orgId, mCode, JSON.stringify(merchantRecord));
  }

  res.json({ success: true, id, message: 'Vendor registered successfully' });
});

// POST /api/organization/vendors/accounts
router.post('/vendors/accounts', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const fullName = String(req.body.full_name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const phone = req.body.phone ? String(req.body.phone).trim() : null;
  const merchantCode = req.body.merchant_code ? String(req.body.merchant_code).trim().toUpperCase() : null;

  if (!fullName || !email || password.length < 12) {
    return res.status(400).json({ detail: 'Vendor name, email, and password (min 12 chars) are required.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (existing) {
    return res.status(400).json({ detail: 'A user with this email already exists.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone, designation, department_name)
    VALUES (?, ?, ?, ?, 'vendor', ?, ?, 'Vendor', 'Vendors')
  `).run(email, fullName, hash, password, orgId, phone);

  const userId = Number(result.lastInsertRowid);
  const resolvedCode = merchantCode || `VEND-${userId}`;

  res.json({
    id: userId,
    email,
    full_name: fullName,
    merchant_code: resolvedCode,
    role: 'vendor'
  });
});

// PATCH /api/organization/vendors/accounts/:id/access
router.patch('/vendors/accounts/:id/access', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const active = Boolean(req.body.active);
  db.prepare("UPDATE users SET is_active = ? WHERE id = ? AND organization_id = ? AND role = 'vendor'")
    .run(active ? 1 : 0, req.params.id, orgId);
  res.json({ success: true, active });
});

// PUT /api/organization/departments/:id
router.put('/departments/:id', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const { name, code, description, budget_paise, status } = req.body;
  db.prepare(`
    UPDATE departments
    SET name = COALESCE(?, name),
        code = COALESCE(?, code),
        description = COALESCE(?, description),
        budget_paise = COALESCE(?, budget_paise),
        status = COALESCE(?, status)
    WHERE organization_id = ? AND id = ?
  `).run(
    name || null,
    code ? String(code).toUpperCase() : null,
    description !== undefined ? description : null,
    budget_paise !== undefined ? Number(budget_paise) : null,
    status || null,
    orgId,
    req.params.id
  );
  res.json({ success: true, message: 'Department updated' });
});

const DEFAULT_ORG_SERVICES = [
  { service_key: 'pay_bills', service_name: 'Pay Bills', description: 'One-click vendor & utility bill settlements', icon: 'bolt', enabled: 1 },
  { service_key: 'track_expenses', service_name: 'Track Expenses', description: 'Real-time departmental spend visibility', icon: 'bars', enabled: 1 },
  { service_key: 'view_history', service_name: 'View History', description: 'Auditable ledger & payment history logs', icon: 'book', enabled: 1 },
  { service_key: 'salary_details', service_name: 'Salary Details', description: 'Payslip deductions & statutory compliance', icon: 'wallet', enabled: 1 },
  { service_key: 'software_subs', service_name: 'Software Subscriptions', description: 'Manage SaaS tools & enterprise software renewals', icon: 'software', enabled: 1 },
  { service_key: 'office_rent', service_name: 'Office Rent', description: 'Commercial property rent & workspace leases', icon: 'building', enabled: 1 },
  { service_key: 'electricity', service_name: 'Electricity', description: 'Utility electricity bills across offices', icon: 'bolt', enabled: 1 },
  { service_key: 'internet_wifi', service_name: 'Internet/ WiFi', description: 'Broadband, fiber leased lines & connectivity', icon: 'wifi', enabled: 1 },
  { service_key: 'drinking_water', service_name: 'Drinking Water', description: 'Office drinking water & dispenser supplies', icon: 'water', enabled: 1 },
  { service_key: 'housekeeping', service_name: 'Housekeeping', description: 'Facility cleaning & janitorial contracts', icon: 'broom', enabled: 1 },
  { service_key: 'catering', service_name: 'Catering', description: 'Office cafeteria & corporate catering services', icon: 'catering', enabled: 1 },
  { service_key: 'office_maint', service_name: 'Office maintenance', description: 'Repairs, HVAC & facility upkeep', icon: 'wrench', enabled: 1 },
  { service_key: 'security_svcs', service_name: 'Security/ Salary', description: 'Security agency retainers & monthly salary payroll', icon: 'shield', enabled: 1 },
  { service_key: 'cloud_azure', service_name: 'Cloud/ Azure', description: 'AWS, Azure & GCP cloud hosting bills', icon: 'cloud', enabled: 1 }
];

function getOrSeedOrgServices(orgId) {
  const rows = db.prepare("SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'org_services' ORDER BY id").all(orgId);
  const existingMap = new Map(rows.map(r => [r.record_id, JSON.parse(r.data)]));
  const allowedKeys = new Set(DEFAULT_ORG_SERVICES.map(s => s.service_key));

  // Remove obsolete keys no longer present in Finance quick actions
  for (const r of rows) {
    if (!allowedKeys.has(r.record_id)) {
      db.prepare("DELETE FROM new_ui_records WHERE organization_id = ? AND collection = 'org_services' AND record_id = ?")
        .run(orgId, r.record_id);
    }
  }

  const upsertStmt = db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'org_services', ?, ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `);

  return DEFAULT_ORG_SERVICES.map((svc) => {
    const prev = existingMap.get(svc.service_key);
    const merged = {
      id: svc.service_key,
      ...svc,
      enabled: prev && prev.enabled !== undefined ? (prev.enabled ? 1 : 0) : svc.enabled
    };
    if (!prev || prev.service_name !== svc.service_name || prev.icon !== svc.icon) {
      upsertStmt.run(orgId, svc.service_key, JSON.stringify(merged));
    }
    return merged;
  });
}

// GET /api/organization/services
router.get('/services', (req, res) => {
  const orgId = req.user.organization_id || 1;
  res.json({ services: getOrSeedOrgServices(orgId) });
});

// PUT /api/organization/services
router.put('/services', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const updates = Array.isArray(req.body.services) ? req.body.services : [];
  const current = getOrSeedOrgServices(orgId);
  const byKey = new Map(current.map(s => [s.service_key, s]));

  const upsertStmt = db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'org_services', ?, ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `);

  for (const u of updates) {
    const item = byKey.get(u.service_key);
    if (item) {
      item.enabled = u.enabled ? 1 : 0;
      upsertStmt.run(orgId, item.service_key, JSON.stringify(item));
    }
  }

  res.json({ success: true, message: 'Services updated' });
});

// GET /api/organization/subscription
router.get('/subscription', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) || { id: orgId, name: 'Organization', plan: 'PoC', status: 'active', created_at: new Date().toISOString() };
  const storedSub = getOrgRecord(0, 'subscriptions', String(orgId));
  const empCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE organization_id = ? AND role = 'employee'").get(orgId).count;
  const deptCount = db.prepare('SELECT COUNT(*) as count FROM departments WHERE organization_id = ?').get(orgId).count;
  const policyCount = db.prepare("SELECT COUNT(*) as count FROM new_ui_records WHERE organization_id = ? AND collection = 'corporate_policies'").get(orgId).count;

  const expiresAt = storedSub?.expiry_date || new Date(Date.now() + 30 * 86400000).toISOString();
  const daysRemaining = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000));

  const renewalRows = db.prepare("SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'renewal_requests' ORDER BY id DESC").all(orgId);
  const renewalRequests = renewalRows.map(r => ({ id: r.record_id, ...JSON.parse(r.data) }));

  res.json({
    subscription: {
      id: String(orgId),
      plan_name: storedSub?.plan_name || org.plan || 'Proof of Concept',
      plan_code: storedSub?.plan_code || org.plan || 'PoC',
      status: storedSub?.status || org.status || 'active',
      billing_cycle: storedSub?.billing_cycle || 'monthly',
      start_date: storedSub?.start_date || org.created_at,
      expires_at: expiresAt,
      expiry_date: expiresAt
    },
    usage: {
      currentEmployees: empCount,
      maxEmployees: storedSub?.max_users || 50,
      currentDepartments: deptCount,
      maxDepartments: 50,
      currentPolicies: policyCount,
      maxPolicies: 'Unlimited'
    },
    reminder: {
      isExpiringSoon: daysRemaining <= 15,
      daysRemaining
    },
    renewalRequests
  });
});

// POST /api/organization/subscription/renewal-requests
router.post('/subscription/renewal-requests', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const requestId = `REN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const payload = {
    id: requestId,
    requested_plan: req.body.requestedPlan || 'Enterprise Plus',
    duration_months: Number(req.body.durationMonths) || 12,
    notes: req.body.notes || '',
    status: 'pending',
    requested_by: req.user.email,
    created_at: new Date().toISOString()
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'renewal_requests', ?, ?, datetime('now'))
  `).run(orgId, requestId, JSON.stringify(payload));

  res.json({ success: true, requestId, message: 'Renewal request submitted' });
});

// GET /api/organization/reports
router.get('/reports', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const reportType = String(req.query.type || 'employees');
  let records = [];

  if (reportType === 'employees' || reportType === 'allowances') {
    const users = db.prepare("SELECT id, full_name, email, phone, department_name, designation, is_active, created_at FROM users WHERE organization_id = ? AND role = 'employee' ORDER BY id DESC").all(orgId);
    records = users.map(u => ({
      employee_id: `EMP-${u.id.toString().padStart(4, '0')}`,
      name: u.full_name,
      email: u.email,
      department: u.department_name || 'General',
      designation: u.designation || 'Staff',
      status: u.is_active ? 'Active' : 'Disabled',
      joined: u.created_at
    }));
  } else if (reportType === 'finance') {
    const users = db.prepare("SELECT id, full_name, email, phone, designation, is_active, created_at FROM users WHERE organization_id = ? AND role = 'finance' ORDER BY id DESC").all(orgId);
    records = users.map(u => ({
      member_id: `FIN-${u.id.toString().padStart(4, '0')}`,
      name: u.full_name,
      email: u.email,
      designation: u.designation || 'Finance Controller',
      status: u.is_active ? 'Active' : 'Disabled',
      created_at: u.created_at
    }));
  } else if (reportType === 'departments' || reportType === 'variance') {
    const depts = db.prepare('SELECT id, name, code, budget_paise, status, created_at FROM departments WHERE organization_id = ? ORDER BY id DESC').all(orgId);
    records = depts.map(d => ({
      code: d.code,
      name: d.name,
      budget_inr: `₹${((d.budget_paise || 0) / 100).toLocaleString('en-IN')}`,
      status: d.status,
      created_at: d.created_at
    }));
  } else if (reportType === 'vendors') {
    const rows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'vendors' ORDER BY id DESC").all(orgId);
    records = rows.map(r => {
      const v = JSON.parse(r.data);
      return {
        merchant_code: v.vendor_code,
        name: v.name,
        category: v.category,
        email: v.email,
        phone: v.phone || '—',
        upi_id: v.upi_id || '—',
        status: v.status || 'verified'
      };
    });
  } else if (reportType === 'policies' || reportType === 'expirations') {
    const rows = db.prepare("SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'corporate_policies' ORDER BY id DESC").all(orgId);
    records = rows.map(r => {
      const p = JSON.parse(r.data);
      return {
        policy_id: p.id,
        policy_name: p.policy_name,
        requested_inr: `₹${((p.requested_amount_paise || 0) / 100).toLocaleString('en-IN')}`,
        allocated_inr: `₹${((p.allocated_amount_paise || 0) / 100).toLocaleString('en-IN')}`,
        validity: `${p.start_date} to ${p.expiry_date}`,
        status: p.status
      };
    });
  } else if (reportType === 'services') {
    records = getOrSeedOrgServices(orgId).map(s => ({
      service_key: s.service_key,
      service_name: s.service_name,
      enabled: s.enabled ? 'Enabled' : 'Disabled'
    }));
  } else if (reportType === 'transactions' || reportType === 'vendor_payments' || reportType === 'ledger' || reportType === 'spending_limits') {
    const txs = db.prepare('SELECT id, policy_name, merchant_name, merchant_code, category, amount_paise, status, receipt_number, created_at FROM transactions WHERE organization_id = ? ORDER BY id DESC LIMIT 100').all(orgId);
    records = txs.map(t => ({
      receipt_number: t.receipt_number || `TX-${t.id}`,
      policy: t.policy_name || '—',
      merchant: `${t.merchant_name || '—'} (${t.merchant_code || ''})`,
      category: t.category || 'General',
      amount_inr: `₹${((t.amount_paise || 0) / 100).toLocaleString('en-IN')}`,
      status: t.status,
      date: t.created_at
    }));
  } else if (reportType === 'support') {
    const rows = db.prepare("SELECT record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'support_tickets' ORDER BY id DESC").all(orgId);
    records = rows.map(r => JSON.parse(r.data));
  } else if (reportType === 'security') {
    const audits = db.prepare('SELECT id, action, object_type, object_id, created_at FROM audit_events WHERE organization_id = ? ORDER BY id DESC LIMIT 50').all(orgId);
    records = audits;
  } else {
    records = [{
      organization_id: orgId,
      report_type: reportType,
      status: 'Active',
      generated_at: new Date().toISOString()
    }];
  }

  res.json({ reportType, records });
});

// GET /api/organization/support/tickets
router.get('/support/tickets', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const rows = db.prepare("SELECT record_id, data, created_at FROM new_ui_records WHERE organization_id = ? AND collection = 'support_tickets' ORDER BY id DESC").all(orgId);
  res.json({
    tickets: rows.map(r => ({
      id: r.record_id,
      created_at: r.created_at,
      ...JSON.parse(r.data)
    }))
  });
});

// POST /api/organization/support/tickets
router.post('/support/tickets', (req, res) => {
  const orgId = req.user.organization_id || 1;
  const ticketNumber = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const ticket = {
    id: ticketNumber,
    ticket_number: ticketNumber,
    subject: String(req.body.subject || 'Support Inquiry').trim(),
    category: String(req.body.category || 'General'),
    priority: String(req.body.priority || 'normal'),
    message: String(req.body.message || '').trim(),
    status: 'open',
    user_email: req.user.email,
    created_at: new Date().toISOString()
  };

  db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, 'support_tickets', ?, ?, datetime('now'))
  `).run(orgId, ticketNumber, JSON.stringify(ticket));

  db.prepare(`
    INSERT INTO audit_events (organization_id, actor_id, action, object_type, object_id, details)
    VALUES (?, ?, 'ticket.created', 'support_ticket', ?, ?)
  `).run(
    orgId,
    req.user.id || null,
    ticketNumber,
    JSON.stringify({
      subject: ticket.subject,
      category: ticket.category,
      priority: ticket.priority
    })
  );

  res.json({ success: true, ticketNumber, message: 'Support ticket created' });
});

module.exports = router;
