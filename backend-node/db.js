const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const dbDir = path.resolve(__dirname, '../database');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, 'erupee_sqlite.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS organizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    cin_number TEXT,
    gst_number TEXT,
    plan TEXT DEFAULT 'PoC',
    status TEXT DEFAULT 'active',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    provisioned_password TEXT,
    role TEXT NOT NULL,
    organization_id INTEGER,
    is_active INTEGER DEFAULT 1,
    phone TEXT,
    department_name TEXT,
    designation TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS new_ui_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    collection TEXT NOT NULL,
    record_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(organization_id, collection, record_id)
  );

  CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    description TEXT,
    budget_paise INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS policies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    employee_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    policy_type TEXT DEFAULT 'travel',
    currency TEXT DEFAULT 'INR',
    requested_amount_paise INTEGER DEFAULT 0,
    approved_amount_paise INTEGER DEFAULT 0,
    allocated_amount_paise INTEGER DEFAULT 0,
    used_amount_paise INTEGER DEFAULT 0,
    daily_spending_limit_paise INTEGER DEFAULT 0,
    per_tx_limit_paise INTEGER DEFAULT 0,
    start_date TEXT,
    end_date TEXT,
    expiry_date TEXT,
    status TEXT DEFAULT 'active',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    employee_id INTEGER,
    policy_id INTEGER,
    policy_name TEXT,
    merchant_id TEXT,
    merchant_name TEXT,
    merchant_code TEXT,
    category TEXT,
    amount_paise INTEGER NOT NULL,
    status TEXT DEFAULT 'SUCCESS',
    rejection_reason TEXT,
    idempotency_key TEXT,
    payment_method TEXT DEFAULT 'e-Rupee QR',
    receipt_number TEXT,
    reference_note TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT,
    message TEXT,
    type TEXT DEFAULT 'info',
    read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER,
    actor_id INTEGER,
    action TEXT NOT NULL,
    object_type TEXT,
    object_id TEXT,
    details TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS employee_beneficiaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    user_id INTEGER,
    company_employee_id TEXT,
    serial_no TEXT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    department TEXT,
    designation TEXT NOT NULL,
    salary_paise INTEGER NOT NULL DEFAULT 0,
    account_holder_name TEXT NOT NULL,
    account_number_enc TEXT NOT NULL,
    account_last4 TEXT NOT NULL,
    ifsc_code TEXT NOT NULL,
    bank_name TEXT NOT NULL,
    razorpay_contact_id TEXT,
    razorpay_fund_account_id TEXT,
    registration_status TEXT NOT NULL DEFAULT 'pending',
    registration_error TEXT,
    registered_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (organization_id) REFERENCES organizations(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_emp_ben_org_email
    ON employee_beneficiaries(organization_id, email);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_emp_ben_org_company_id
    ON employee_beneficiaries(organization_id, company_employee_id)
    WHERE company_employee_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS payroll_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_code TEXT UNIQUE NOT NULL,
    organization_id INTEGER NOT NULL,
    created_by_user_id INTEGER,
    payroll_month TEXT NOT NULL,
    payout_mode TEXT NOT NULL DEFAULT 'IMPS',
    environment TEXT NOT NULL DEFAULT 'test',
    employee_count INTEGER NOT NULL DEFAULT 0,
    total_amount_paise INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft',
    notes TEXT,
    executed_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (organization_id) REFERENCES organizations(id)
  );

  CREATE TABLE IF NOT EXISTS payroll_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payroll_run_id INTEGER NOT NULL,
    organization_id INTEGER NOT NULL,
    beneficiary_id INTEGER NOT NULL,
    employee_name TEXT NOT NULL,
    employee_email TEXT NOT NULL,
    designation TEXT NOT NULL,
    department TEXT,
    salary_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    account_last4 TEXT NOT NULL,
    ifsc_code TEXT NOT NULL,
    razorpay_contact_id TEXT,
    razorpay_fund_account_id TEXT,
    idempotency_key TEXT UNIQUE NOT NULL,
    razorpay_payout_id TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending',
    utr TEXT,
    failure_reason TEXT,
    raw_response_json TEXT,
    initiated_at TEXT,
    processed_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (payroll_run_id) REFERENCES payroll_runs(id),
    FOREIGN KEY (organization_id) REFERENCES organizations(id),
    FOREIGN KEY (beneficiary_id) REFERENCES employee_beneficiaries(id)
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_item_unique_emp
    ON payroll_items(payroll_run_id, beneficiary_id);

  CREATE TABLE IF NOT EXISTS payout_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER,
    payroll_run_id INTEGER,
    payroll_item_id INTEGER,
    razorpay_payout_id TEXT,
    event_type TEXT NOT NULL,
    status TEXT,
    signature_verified INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

// Helper to seed users and org
function seedDatabase() {
  const orgCount = db.prepare('SELECT COUNT(*) as count FROM organizations').get().count;
  if (orgCount === 0) {
    // Create demo org
    const insertOrg = db.prepare(`
      INSERT INTO organizations (id, name, cin_number, gst_number, plan, status, created_at)
      VALUES (1, 'Northstar Demo Organization', 'U72900KA2021PTC145890', '29AABCU9603R1Z7', 'PoC', 'active', datetime('now'))
    `);
    insertOrg.run();
  }

  // Seed default plans in new_ui_records (org_id 0)
  const defaultPlans = [
    {
      id: 'poc',
      code: 'PoC',
      name: 'Proof of Concept',
      description: 'Small pilot workspace for evaluating the platform.',
      monthly_price_paise: 9900,
      annual_price_paise: 99000,
      duration_months: 1,
      max_users: 5,
      max_transaction_limit_paise: 10000000,
      features: ['core_wallet', 'basic_reports'],
      grace_period_days: 7,
      status: 'active',
      created_at: new Date().toISOString()
    },
    {
      id: 'starter',
      code: 'Starter',
      name: 'Starter',
      description: 'For growing teams that need routine finance operations.',
      monthly_price_paise: 49900,
      annual_price_paise: 499000,
      duration_months: 12,
      max_users: 50,
      max_transaction_limit_paise: 100000000,
      features: ['core_wallet', 'basic_reports', 'policy_engine', 'finance_services'],
      grace_period_days: 15,
      status: 'active',
      created_at: new Date().toISOString()
    },
    {
      id: 'enterprise',
      code: 'Enterprise',
      name: 'Enterprise',
      description: 'Full platform access with the highest operating limits.',
      monthly_price_paise: 199900,
      annual_price_paise: 1999000,
      duration_months: 12,
      max_users: 500,
      max_transaction_limit_paise: 1000000000,
      features: ['core_wallet', 'basic_reports', 'policy_engine', 'finance_services', 'audit_export', 'priority_support'],
      grace_period_days: 30,
      status: 'active',
      created_at: new Date().toISOString()
    }
  ];

  const putRecord = db.prepare(`
    INSERT INTO new_ui_records (organization_id, collection, record_id, data, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
  `);

  for (const plan of defaultPlans) {
    putRecord.run(0, 'plans', plan.id, JSON.stringify(plan));
  }

  // Ensure default approval rules for org 1
  putRecord.run(1, 'approval_rules', 'default', JSON.stringify({
    thresholdPaise: 10000000,
    alwaysApprovalCategories: ['salary', 'security agency'],
    requiredApprovers: 1
  }));

  // Ensure initial users
  const envSuperEmail = process.env.SUPERADMIN_EMAIL || 'sannikumar1732003@gmail.com';
  const envSuperPass = process.env.SUPERADMIN_PASSWORD || 'Sanni@116025';
  const envFinanceEmail = process.env.FINANCE_EMAIL || 'spandanaindira02@gmail.com';
  const envFinancePass = process.env.FINANCE_PASSWORD || 'Spandu@19090';
  const defaultPass = process.env.DEMO_PASSWORD || 'LocalDemoPass123!';

  const users = [
    {
      email: envSuperEmail,
      full_name: 'Platform Super Admin',
      password: envSuperPass,
      role: 'super_admin',
      org_id: null,
      phone: '+91-9876543210',
      designation: 'Platform Administrator'
    },
    {
      email: 'admin@erupee.local',
      full_name: 'Demo Org Administrator',
      password: defaultPass,
      role: 'org_admin',
      org_id: 1,
      phone: '+91-9876543211',
      designation: 'VP Operations'
    },
    {
      email: envFinanceEmail,
      full_name: 'Finance Approver',
      password: envFinancePass,
      role: 'finance',
      org_id: 1,
      phone: '+91-9876543212',
      designation: 'Finance Controller'
    },
    {
      email: 'employee@erupee.local',
      full_name: 'Demo Employee',
      password: defaultPass,
      role: 'employee',
      org_id: 1,
      phone: '+91-9876543213',
      designation: 'Senior Engineer'
    }
  ];

  const checkUser = db.prepare('SELECT id FROM users WHERE email = ?');
  const insertUser = db.prepare(`
    INSERT INTO users (email, full_name, password_hash, provisioned_password, role, organization_id, phone, designation)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const u of users) {
    const existing = checkUser.get(u.email);
    if (!existing) {
      const hash = bcrypt.hashSync(u.password, 10);
      insertUser.run(u.email, u.full_name, hash, u.password, u.role, u.org_id, u.phone, u.designation);
    }
  }

  // Ensure default department for org 1
  const deptCount = db.prepare('SELECT COUNT(*) as count FROM departments WHERE organization_id = 1').get().count;
  if (deptCount === 0) {
    db.prepare(`
      INSERT INTO departments (organization_id, name, code, description, budget_paise, status)
      VALUES (1, 'Engineering', 'ENG', 'Product Development & Core Platform', 50000000, 'active')
    `).run();
    db.prepare(`
      INSERT INTO departments (organization_id, name, code, description, budget_paise, status)
      VALUES (1, 'Sales & Marketing', 'MKT', 'Client acquisition and marketing campaigns', 25000000, 'active')
    `).run();
  }

  // Ensure demo employee policy
  const emp = checkUser.get('employee@erupee.local');
  if (emp) {
    const policyCount = db.prepare('SELECT COUNT(*) as count FROM policies WHERE organization_id = 1 AND employee_id = ?').get(emp.id).count;
    if (policyCount === 0) {
      db.prepare(`
        INSERT INTO policies (
          organization_id, employee_id, name, description, policy_type,
          requested_amount_paise, approved_amount_paise, allocated_amount_paise, used_amount_paise,
          daily_spending_limit_paise, per_tx_limit_paise, start_date, end_date, expiry_date, status
        ) VALUES (
          1, ?, 'Corporate Travel Allowance', 'Allowance for inter-city travel and client meetings', 'travel',
          3000000, 3000000, 3000000, 540000,
          1000000, 500000, '2026-01-01', '2026-12-31', '2026-12-31', 'active'
        )
      `).run(emp.id);
    }
  }
}

seedDatabase();

module.exports = {
  db,
  seedDatabase
};
