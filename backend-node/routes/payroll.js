const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { db } = require('../db');
const { authenticate, requireRoles } = require('../middleware/auth');
const { decryptText } = require('../utils/crypto');
const {
  assertTestMode,
  extractRazorpayError,
  isUncertainError,
  getSourceAccountNumber,
  getWebhookSecret,
  verifyWebhookSignature,
  createContact,
  createBankFundAccount,
  createPayout,
  fetchPayout
} = require('../services/razorpayx');
const {
  DESIGNATION_SALARY_RUPEES,
  resolveDesignationSalary,
  serializeBeneficiary,
  upsertEmployeeBeneficiary,
  syncOrgEmployees
} = require('../services/employeeSync');

function requireOrgContext(req, res) {
  const orgId = Number(req.user?.organization_id);
  if (!orgId) {
    res.status(403).json({ detail: 'Organization context required' });
    return null;
  }
  return orgId;
}

// Stage 1: Get employees + RazorpayX beneficiary registration status (org-isolated)
router.get('/employees', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  syncOrgEmployees(orgId);

  const benRows = db
    .prepare('SELECT * FROM employee_beneficiaries WHERE organization_id = ? AND is_active = 1 ORDER BY id DESC')
    .all(orgId);

  const beneficiaries = benRows.map(serializeBeneficiary);

  // Also include org users (role = 'employee') not yet in employee_beneficiaries so they can add bank details & register
  const benEmails = new Set(beneficiaries.map((b) => b.email.toLowerCase()));
  const orgUsers = db
    .prepare("SELECT * FROM users WHERE organization_id = ? AND role = 'employee' AND is_active = 1 ORDER BY id DESC")
    .all(orgId);

  const pendingBankUsers = orgUsers
    .filter((u) => !benEmails.has(String(u.email).toLowerCase()))
    .map((u) => {
      const resolved = resolveDesignationSalary(u.designation);
      return {
        id: null,
        user_id: u.id,
        organization_id: orgId,
        company_employee_id: null,
        serial_no: `EMP-${String(u.id).padStart(4, '0')}`,
        full_name: u.full_name,
        email: u.email,
        phone: u.phone,
        department: u.department_name || 'General',
        designation: u.designation || 'Engineer',
        designation_grade: resolved.designationCode,
        salary_paise: resolved.salaryPaise,
        account_holder_name: u.full_name,
        account_number_masked: '',
        account_last4: '',
        ifsc_code: '',
        bank_name: '',
        razorpay_contact_id: null,
        razorpay_fund_account_id: null,
        registration_status: 'needs_bank_details',
        registration_error: null,
        registered_at: null,
        is_active: true
      };
    });

  res.json({
    mode: 'test',
    designation_salaries: DESIGNATION_SALARY_RUPEES,
    employees: [...beneficiaries, ...pendingBankUsers]
  });
});

// Stage 1: Create/save employee with encrypted bank details (optionally register with RazorpayX immediately)
router.post('/employees', authenticate, requireRoles('org_admin', 'finance'), async (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  try {
    const {
      name,
      full_name,
      email,
      phone,
      department,
      designation,
      serial_no,
      serialNo,
      account_holder_name,
      account_number,
      accountNumber,
      ifsc_code,
      ifsc,
      bank_name,
      bankName,
      registerNow
    } = req.body;

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanAcct = String(account_number || accountNumber || '').replace(/\s+/g, '');
    const cleanIfsc = String(ifsc_code || ifsc || '').trim().toUpperCase();
    const cleanBank = String(bank_name || bankName || '').trim();
    const cleanName = String(full_name || name || '').trim();
    const cleanDesig = String(designation || '').trim();

    if (!cleanName || !cleanEmail || !cleanDesig) {
      return res.status(400).json({ detail: 'Name, email, and designation are required.' });
    }
    if (!/^\d{9,18}$/.test(cleanAcct)) {
      return res.status(400).json({ detail: 'Bank account number must be 9 to 18 digits.' });
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      return res.status(400).json({ detail: 'Valid 11-character IFSC code is required.' });
    }
    if (!cleanBank) {
      return res.status(400).json({ detail: 'Bank name is required.' });
    }

    const dup = db
      .prepare('SELECT id, razorpay_contact_id, razorpay_fund_account_id FROM employee_beneficiaries WHERE organization_id = ? AND email = ?')
      .get(orgId, cleanEmail);

    if (dup) {
      return res.status(409).json({
        detail: `Employee with email ${cleanEmail} already exists in this organization.`,
        beneficiaryId: dup.id,
        razorpay_contact_id: dup.razorpay_contact_id,
        razorpay_fund_account_id: dup.razorpay_fund_account_id
      });
    }

    const saved = upsertEmployeeBeneficiary(orgId, {
      serial_no: serial_no || serialNo,
      full_name: cleanName,
      email: cleanEmail,
      phone,
      department,
      designation: cleanDesig,
      account_holder_name: account_holder_name || cleanName,
      account_number: cleanAcct,
      ifsc_code: cleanIfsc,
      bank_name: cleanBank
    });

    if (registerNow) {
      const regResult = await registerBeneficiaryInRazorpayX(orgId, saved.id);
      return res.status(201).json({
        success: true,
        mode: 'test',
        employee: regResult.beneficiary
      });
    }

    res.status(201).json({
      success: true,
      mode: 'test',
      employee: saved
    });
  } catch (error) {
    const status = error.statusCode || 400;
    res.status(status).json({ detail: error.message || 'Failed to save employee' });
  }
});

async function registerBeneficiaryInRazorpayX(orgId, beneficiaryId) {
  assertTestMode();

  const row = db
    .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
    .get(beneficiaryId, orgId);

  if (!row) {
    const err = new Error('Employee beneficiary not found in your organization');
    err.statusCode = 404;
    throw err;
  }

  // Prevent duplicate registration when both IDs already exist
  if (row.razorpay_contact_id && row.razorpay_fund_account_id && row.registration_status === 'registered') {
    const err = new Error('Employee is already registered as a RazorpayX beneficiary');
    err.statusCode = 409;
    err.existing = serializeBeneficiary(row);
    throw err;
  }

  // Also prevent duplicate bank account+IFSC registrations across different records in the same organization
  const possibleSameLast4 = db
    .prepare(`
      SELECT id, full_name, email, account_number_enc, razorpay_contact_id, razorpay_fund_account_id
      FROM employee_beneficiaries
      WHERE organization_id = ? AND id != ? AND account_last4 = ? AND ifsc_code = ? AND razorpay_fund_account_id IS NOT NULL
    `)
    .all(orgId, row.id, row.account_last4, row.ifsc_code);

  const plainAccountNumber = decryptText(row.account_number_enc);

  for (const candidate of possibleSameLast4) {
    if (decryptText(candidate.account_number_enc) === plainAccountNumber) {
      const err = new Error(
        `Duplicate bank account: already registered for ${candidate.full_name} (${candidate.email})`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  let contactId = row.razorpay_contact_id;
  if (!contactId) {
    try {
      const contactRes = await createContact({
        name: row.full_name,
        email: row.email,
        contact: row.phone,
        reference_id: `org${orgId}_emp${row.id}`,
        notes: {
          organization_id: String(orgId),
          employee_id: String(row.id),
          designation: row.designation,
          environment: 'test'
        }
      });
      contactId = contactRes.id;
      db.prepare(`
        UPDATE employee_beneficiaries
        SET razorpay_contact_id = ?, registration_error = NULL, updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(contactId, row.id, orgId);
    } catch (error) {
      const parsed = extractRazorpayError(error);
      db.prepare(`
        UPDATE employee_beneficiaries
        SET registration_status = 'failed', registration_error = ?, updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(parsed.description, row.id, orgId);
      const err = new Error(`RazorpayX contact creation failed: ${parsed.description}`);
      err.statusCode = parsed.status || 502;
      throw err;
    }
  }

  let fundAccountId = row.razorpay_fund_account_id;
  if (!fundAccountId) {
    try {
      const faRes = await createBankFundAccount({
        contact_id: contactId,
        name: row.account_holder_name || row.full_name,
        ifsc: row.ifsc_code,
        account_number: plainAccountNumber
      });
      fundAccountId = faRes.id;
      db.prepare(`
        UPDATE employee_beneficiaries
        SET razorpay_fund_account_id = ?,
            registration_status = 'registered',
            registration_error = NULL,
            registered_at = datetime('now'),
            updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(fundAccountId, row.id, orgId);
    } catch (error) {
      const parsed = extractRazorpayError(error);
      db.prepare(`
        UPDATE employee_beneficiaries
        SET registration_status = 'failed', registration_error = ?, updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(parsed.description, row.id, orgId);
      const err = new Error(`RazorpayX fund account creation failed: ${parsed.description}`);
      err.statusCode = parsed.status || 502;
      throw err;
    }
  }

  const updated = db
    .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
    .get(row.id, orgId);

  // Sync status back to mirrored company record if linked
  if (updated.company_employee_id) {
    const rec = db
      .prepare("SELECT id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'employees' AND record_id = ?")
      .get(orgId, updated.company_employee_id);
    if (rec) {
      const data = JSON.parse(rec.data);
      data.beneficiaryId = updated.id;
      data.razorpayContactId = updated.razorpay_contact_id;
      data.razorpayFundAccountId = updated.razorpay_fund_account_id;
      data.registrationStatus = updated.registration_status;
      data.accountNumber = `••••${updated.account_last4}`;
      db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE id = ?")
        .run(JSON.stringify(data), rec.id);
    }
  }

  return {
    beneficiary: serializeBeneficiary(updated)
  };
}

// Stage 1: Register an employee as a RazorpayX Contact + Bank Fund Account
// :id can be beneficiary.id, company_employee_id (e.g. imx4...), or user:<user_id>
router.post('/employees/:id/register', authenticate, requireRoles('org_admin', 'finance'), async (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  try {
    syncOrgEmployees(orgId);
    const paramId = String(req.params.id).trim();
    let beneficiary = null;

    if (/^\d+$/.test(paramId)) {
      beneficiary = db
        .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
        .get(Number(paramId), orgId);
    }
    if (!beneficiary) {
      beneficiary = db
        .prepare('SELECT * FROM employee_beneficiaries WHERE company_employee_id = ? AND organization_id = ?')
        .get(paramId, orgId);
    }

    // Support onboarding an Org Admin user (`user:<id>` or `user_id` body field) with bank details
    if (!beneficiary && (paramId.startsWith('user:') || req.body.user_id)) {
      const uid = paramId.startsWith('user:') ? Number(paramId.slice(5)) : Number(req.body.user_id);
      const user = db
        .prepare("SELECT * FROM users WHERE id = ? AND organization_id = ? AND role = 'employee'")
        .get(uid, orgId);
      if (!user) {
        return res.status(404).json({ detail: 'Employee user not found in your organization' });
      }
      const { account_number, accountNumber, ifsc_code, ifsc, bank_name, bankName, account_holder_name, designation } = req.body;
      const acct = String(account_number || accountNumber || '').replace(/\s+/g, '');
      const cleanIfsc = String(ifsc_code || ifsc || '').trim().toUpperCase();
      const cleanBank = String(bank_name || bankName || '').trim();
      if (!/^\d{9,18}$/.test(acct) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc) || !cleanBank) {
        return res.status(400).json({ detail: 'Valid account_number, ifsc_code, and bank_name are required' });
      }
      beneficiary = upsertEmployeeBeneficiary(orgId, {
        user_id: user.id,
        serial_no: `EMP-${String(user.id).padStart(4, '0')}`,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        department: user.department_name || 'General',
        designation: designation || user.designation || 'E1',
        account_holder_name: account_holder_name || user.full_name,
        account_number: acct,
        ifsc_code: cleanIfsc,
        bank_name: cleanBank
      });
    }

    if (!beneficiary) {
      return res.status(404).json({ detail: 'Employee not found in your organization' });
    }

    const result = await registerBeneficiaryInRazorpayX(orgId, beneficiary.id);
    res.json({
      success: true,
      mode: 'test',
      message: 'Employee registered as RazorpayX Contact and Bank Fund Account (Test Mode).',
      employee: result.beneficiary
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({
      detail: error.message || 'Beneficiary registration failed',
      existing: error.existing || undefined
    });
  }
});

function currentPayrollMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function summarizeRunStatuses(items) {
  const counts = {
    pending: 0,
    initiating: 0,
    queued: 0,
    processing: 0,
    processed: 0,
    failed: 0,
    reversed: 0,
    cancelled: 0,
    uncertain: 0
  };
  for (const item of items) {
    const st = String(item.status || 'pending').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(counts, st)) {
      counts[st] += 1;
    }
  }
  return counts;
}

function serializePayrollItem(item) {
  return {
    id: item.id,
    payroll_run_id: item.payroll_run_id,
    organization_id: item.organization_id,
    beneficiary_id: item.beneficiary_id,
    employee_name: item.employee_name,
    employee_email: item.employee_email,
    designation: item.designation,
    department: item.department,
    salary_paise: item.salary_paise,
    currency: item.currency,
    account_number_masked: item.account_last4 ? `••••${item.account_last4}` : '',
    account_last4: item.account_last4,
    ifsc_code: item.ifsc_code,
    razorpay_contact_id: item.razorpay_contact_id,
    razorpay_fund_account_id: item.razorpay_fund_account_id,
    idempotency_key: item.idempotency_key,
    razorpay_payout_id: item.razorpay_payout_id,
    status: item.status,
    utr: item.utr,
    failure_reason: item.failure_reason,
    initiated_at: item.initiated_at,
    processed_at: item.processed_at,
    created_at: item.created_at,
    updated_at: item.updated_at
  };
}

// Stage 2: Preview calculated payroll totals for selected employees
router.post('/preview', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  syncOrgEmployees(orgId);
  const rawIds = Array.isArray(req.body.employeeIds) ? req.body.employeeIds : [];
  const ids = [...new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];

  if (ids.length === 0) {
    return res.status(400).json({ detail: 'Select at least one employee beneficiary for payroll.' });
  }

  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM employee_beneficiaries WHERE organization_id = ? AND is_active = 1 AND id IN (${placeholders})`)
    .all(orgId, ...ids);

  if (rows.length !== ids.length) {
    return res.status(404).json({ detail: 'One or more selected employees were not found in your organization.' });
  }

  const employees = rows.map(serializeBeneficiary);
  const totalAmountPaise = employees.reduce((sum, e) => sum + e.salary_paise, 0);
  const unregisteredCount = employees.filter((e) => !e.razorpay_fund_account_id).length;

  res.json({
    mode: 'test',
    employee_count: employees.length,
    total_amount_paise: totalAmountPaise,
    unregistered_count: unregisteredCount,
    ready_for_payout: unregisteredCount === 0 && totalAmountPaise > 0,
    employees
  });
});

// Stage 2: Create a payroll run + individual payroll records (server-calculated designation salaries)
router.post('/runs', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  syncOrgEmployees(orgId);
  const rawIds = Array.isArray(req.body.employeeIds) ? req.body.employeeIds : [];
  const ids = [...new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];

  if (ids.length === 0) {
    return res.status(400).json({ detail: 'Select at least one employee to generate a payroll run.' });
  }

  const payrollMonth = /^\d{4}-\d{2}$/.test(String(req.body.payrollMonth || ''))
    ? String(req.body.payrollMonth)
    : currentPayrollMonth();
  const payoutMode = ['IMPS', 'NEFT', 'RTGS'].includes(String(req.body.payoutMode || 'IMPS').toUpperCase())
    ? String(req.body.payoutMode || 'IMPS').toUpperCase()
    : 'IMPS';
  const notes = req.body.notes ? String(req.body.notes).trim().slice(0, 300) : null;

  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM employee_beneficiaries WHERE organization_id = ? AND is_active = 1 AND id IN (${placeholders})`)
    .all(orgId, ...ids);

  if (rows.length !== ids.length) {
    return res.status(404).json({ detail: 'One or more selected employees were not found in your organization.' });
  }

  const calculated = rows.map((row) => {
    const resolved = resolveDesignationSalary(row.designation);
    const salaryPaise = resolved.salaryPaise > 0 ? resolved.salaryPaise : row.salary_paise;
    return { row, salaryPaise };
  });

  const zeroSalary = calculated.find((c) => !c.salaryPaise || c.salaryPaise <= 0);
  if (zeroSalary) {
    return res.status(400).json({
      detail: `Employee ${zeroSalary.row.full_name} does not have a valid salary grade designation (${zeroSalary.row.designation}).`
    });
  }

  const totalAmountPaise = calculated.reduce((sum, c) => sum + c.salaryPaise, 0);
  const runCode = `PAY-${payrollMonth.replace('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const createTx = db.transaction(() => {
    const runRes = db.prepare(`
      INSERT INTO payroll_runs (
        run_code, organization_id, created_by_user_id, payroll_month,
        payout_mode, environment, employee_count, total_amount_paise, status, notes
      ) VALUES (?, ?, ?, ?, ?, 'test', ?, ?, 'draft', ?)
    `).run(runCode, orgId, req.user.id, payrollMonth, payoutMode, calculated.length, totalAmountPaise, notes);

    const runId = runRes.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO payroll_items (
        payroll_run_id, organization_id, beneficiary_id,
        employee_name, employee_email, designation, department,
        salary_paise, currency, account_last4, ifsc_code,
        razorpay_contact_id, razorpay_fund_account_id,
        idempotency_key, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, 'pending')
    `);

    for (const { row, salaryPaise } of calculated) {
      const idempotencyKey = `org${orgId}_run${runId}_ben${row.id}_${crypto.randomBytes(4).toString('hex')}`;
      insertItem.run(
        runId,
        orgId,
        row.id,
        row.full_name,
        row.email,
        row.designation,
        row.department,
        salaryPaise,
        row.account_last4,
        row.ifsc_code,
        row.razorpay_contact_id,
        row.razorpay_fund_account_id,
        idempotencyKey
      );
    }

    db.prepare(`
      INSERT INTO payout_events (organization_id, payroll_run_id, event_type, status, payload_json)
      VALUES (?, ?, 'payroll.run.created', 'draft', ?)
    `).run(orgId, runId, JSON.stringify({ run_code: runCode, employee_count: calculated.length, total_amount_paise: totalAmountPaise }));

    return runId;
  });

  const runId = createTx();
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(runId, orgId);
  const items = db.prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id').all(runId, orgId);

  res.status(201).json({
    success: true,
    mode: 'test',
    run: {
      ...run,
      status_counts: summarizeRunStatuses(items)
    },
    items: items.map(serializePayrollItem)
  });
});

// Stage 2: List payroll runs for the current organization
router.get('/runs', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  const runs = db
    .prepare('SELECT * FROM payroll_runs WHERE organization_id = ? ORDER BY id DESC LIMIT 50')
    .all(orgId);

  const enriched = runs.map((run) => {
    const items = db
      .prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id')
      .all(run.id, orgId);
    return {
      ...run,
      status_counts: summarizeRunStatuses(items),
      items: items.map(serializePayrollItem)
    };
  });

  res.json({
    mode: 'test',
    runs: enriched
  });
});

// Stage 2: Get a specific payroll run and its items
router.get('/runs/:id', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  const param = String(req.params.id).trim();
  const run = /^\d+$/.test(param)
    ? db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(Number(param), orgId)
    : db.prepare('SELECT * FROM payroll_runs WHERE run_code = ? AND organization_id = ?').get(param, orgId);

  if (!run) {
    return res.status(404).json({ detail: 'Payroll run not found in your organization.' });
  }

  const items = db
    .prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id')
    .all(run.id, orgId);

  const events = db
    .prepare('SELECT id, event_type, status, razorpay_payout_id, signature_verified, created_at FROM payout_events WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id DESC LIMIT 100')
    .all(run.id, orgId);

  res.json({
    mode: 'test',
    run: {
      ...run,
      status_counts: summarizeRunStatuses(items)
    },
    items: items.map(serializePayrollItem),
    events
  });
});

function computeAggregateRunStatus(items) {
  if (!items || items.length === 0) return 'draft';
  const statuses = items.map((i) => String(i.status || 'pending').toLowerCase());
  if (statuses.every((s) => s === 'processed')) return 'processed';
  if (statuses.some((s) => s === 'uncertain')) return 'uncertain';
  if (statuses.some((s) => s === 'processing' || s === 'initiating')) return 'processing';
  if (statuses.some((s) => s === 'queued')) return 'queued';
  if (statuses.every((s) => s === 'failed' || s === 'reversed' || s === 'cancelled')) return 'failed';
  if (statuses.some((s) => s === 'processed') && statuses.some((s) => s === 'failed' || s === 'reversed')) {
    return 'partial';
  }
  if (statuses.some((s) => s === 'pending')) return 'draft';
  return 'processing';
}

function refreshRunAggregateStatus(orgId, runId) {
  const items = db
    .prepare('SELECT status FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ?')
    .all(runId, orgId);
  const nextStatus = computeAggregateRunStatus(items);
  db.prepare(`
    UPDATE payroll_runs
    SET status = ?, updated_at = datetime('now')
    WHERE id = ? AND organization_id = ?
  `).run(nextStatus, runId, orgId);
  return nextStatus;
}

// Stage 3: Execute individual test payouts via RazorpayX Payouts API (TEST MODE ONLY)
router.post('/runs/:id/execute', authenticate, requireRoles('org_admin', 'finance'), async (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  try {
    assertTestMode();
  } catch (envErr) {
    return res.status(400).json({ detail: envErr.message });
  }

  const param = String(req.params.id).trim();
  const run = /^\d+$/.test(param)
    ? db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(Number(param), orgId)
    : db.prepare('SELECT * FROM payroll_runs WHERE run_code = ? AND organization_id = ?').get(param, orgId);

  if (!run) {
    return res.status(404).json({ detail: 'Payroll run not found in your organization.' });
  }

  const allItems = db
    .prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id')
    .all(run.id, orgId);

  if (allItems.length === 0) {
    return res.status(400).json({ detail: 'Payroll run contains no employee items.' });
  }

  // Prevent duplicate payout execution
  const pendingItems = allItems.filter((item) => !item.razorpay_payout_id && item.status === 'pending');
  if (pendingItems.length === 0) {
    return res.status(409).json({
      detail: 'Duplicate payout blocked: This payroll run has already been initiated or completed.',
      run: {
        ...run,
        status_counts: summarizeRunStatuses(allItems)
      },
      items: allItems.map(serializePayrollItem)
    });
  }

  // Ensure every item's beneficiary has a RazorpayX Contact + Fund Account before initiating payouts
  for (const item of pendingItems) {
    const ben = db
      .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
      .get(item.beneficiary_id, orgId);

    if (!ben) {
      db.prepare(`
        UPDATE payroll_items
        SET status = 'failed', failure_reason = 'Beneficiary record not found in organization', updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(item.id, orgId);
      continue;
    }

    if (!ben.razorpay_fund_account_id) {
      if (req.body.autoRegisterBeneficiaries) {
        try {
          const reg = await registerBeneficiaryInRazorpayX(orgId, ben.id);
          db.prepare(`
            UPDATE payroll_items
            SET razorpay_contact_id = ?, razorpay_fund_account_id = ?, updated_at = datetime('now')
            WHERE id = ? AND organization_id = ?
          `).run(reg.beneficiary.razorpay_contact_id, reg.beneficiary.razorpay_fund_account_id, item.id, orgId);
        } catch (regErr) {
          db.prepare(`
            UPDATE payroll_items
            SET status = 'failed', failure_reason = ?, updated_at = datetime('now')
            WHERE id = ? AND organization_id = ?
          `).run(regErr.message || 'Beneficiary registration failed', item.id, orgId);
        }
      } else {
        db.prepare(`
          UPDATE payroll_items
          SET status = 'failed',
              failure_reason = 'Employee must be registered as a RazorpayX beneficiary before payout execution.',
              updated_at = datetime('now')
          WHERE id = ? AND organization_id = ?
        `).run(item.id, orgId);
      }
    } else if (!item.razorpay_fund_account_id || item.razorpay_fund_account_id !== ben.razorpay_fund_account_id) {
      db.prepare(`
        UPDATE payroll_items
        SET razorpay_contact_id = ?, razorpay_fund_account_id = ?, updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(ben.razorpay_contact_id, ben.razorpay_fund_account_id, item.id, orgId);
    }
  }

  db.prepare(`
    UPDATE payroll_runs
    SET executed_at = COALESCE(executed_at, datetime('now')), updated_at = datetime('now')
    WHERE id = ? AND organization_id = ?
  `).run(run.id, orgId);

  const itemsToPay = db
    .prepare("SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? AND status = 'pending' AND razorpay_payout_id IS NULL ORDER BY id")
    .all(run.id, orgId);

  for (const item of itemsToPay) {
    // Atomic claim to guarantee no concurrent worker sends duplicate payouts
    const claim = db.prepare(`
      UPDATE payroll_items
      SET status = 'initiating', initiated_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ? AND organization_id = ? AND status = 'pending' AND razorpay_payout_id IS NULL
    `).run(item.id, orgId);

    if (claim.changes === 0) continue;

    try {
      const payoutRes = await createPayout({
        fund_account_id: item.razorpay_fund_account_id,
        amountPaise: item.salary_paise,
        mode: run.payout_mode || 'IMPS',
        reference_id: `${run.run_code}_${item.id}`,
        narration: `Salary ${run.payroll_month} TEST`,
        idempotencyKey: item.idempotency_key,
        notes: {
          organization_id: String(orgId),
          payroll_run_id: String(run.id),
          payroll_item_id: String(item.id),
          run_code: run.run_code,
          employee_email: item.employee_email
        }
      });

      // Never assume processed unless Razorpay explicitly returns status === 'processed'
      const rzpStatus = String(payoutRes.status || 'queued').toLowerCase();
      db.prepare(`
        UPDATE payroll_items
        SET razorpay_payout_id = ?,
            status = ?,
            utr = ?,
            failure_reason = ?,
            raw_response_json = ?,
            processed_at = CASE WHEN ? = 'processed' THEN datetime('now') ELSE processed_at END,
            updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(
        payoutRes.id || null,
        rzpStatus,
        payoutRes.utr || null,
        payoutRes.failure_reason || null,
        JSON.stringify(payoutRes),
        rzpStatus,
        item.id,
        orgId
      );

      db.prepare(`
        INSERT INTO payout_events (
          organization_id, payroll_run_id, payroll_item_id,
          razorpay_payout_id, event_type, status, payload_json
        ) VALUES (?, ?, ?, ?, 'api.payout.created', ?, ?)
      `).run(orgId, run.id, item.id, payoutRes.id || null, rzpStatus, JSON.stringify(payoutRes));
    } catch (error) {
      const parsed = extractRazorpayError(error);
      const uncertain = error.code === 'RAZORPAYX_ACCOUNT_NUMBER_MISSING' ? false : isUncertainError(error);
      const nextStatus = uncertain ? 'uncertain' : 'failed';
      const reason = error.code === 'RAZORPAYX_ACCOUNT_NUMBER_MISSING'
        ? error.message
        : uncertain
          ? `Uncertain response (${parsed.code}): ${parsed.description}. Verify status with Razorpay before retrying.`
          : parsed.description;

      db.prepare(`
        UPDATE payroll_items
        SET status = ?,
            failure_reason = ?,
            raw_response_json = ?,
            updated_at = datetime('now')
        WHERE id = ? AND organization_id = ?
      `).run(
        nextStatus,
        reason,
        JSON.stringify(parsed.raw || { error: parsed.description, code: parsed.code, status: parsed.status }),
        item.id,
        orgId
      );

      db.prepare(`
        INSERT INTO payout_events (
          organization_id, payroll_run_id, payroll_item_id,
          event_type, status, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        orgId,
        run.id,
        item.id,
        uncertain ? 'api.payout.uncertain' : 'api.payout.failed',
        nextStatus,
        JSON.stringify({ code: parsed.code, status: parsed.status, description: reason })
      );
    }
  }

  refreshRunAggregateStatus(orgId, run.id);

  const updatedRun = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(run.id, orgId);
  const finalItems = db.prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id').all(run.id, orgId);

  res.json({
    success: finalItems.some((i) => ['queued', 'processing', 'processed'].includes(i.status)),
    mode: 'test',
    note: 'Razorpay payouts are never marked successful until confirmed by Razorpay (processed).',
    run: {
      ...updatedRun,
      status_counts: summarizeRunStatuses(finalItems)
    },
    items: finalItems.map(serializePayrollItem)
  });
});

// Stage 4: Payroll & RazorpayX Test Mode config status
router.get('/config', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  let testModeActive = false;
  try {
    assertTestMode();
    testModeActive = true;
  } catch {
    testModeActive = false;
  }

  const keyId = String(process.env.RAZORPAYX_KEY_ID || '');
  res.json({
    mode: 'test',
    testModeActive,
    keyIdPrefix: keyId ? `${keyId.slice(0, 12)}...` : null,
    accountNumberConfigured: Boolean(getSourceAccountNumber()),
    webhookSecretConfigured: Boolean(getWebhookSecret()),
    supportedStatuses: ['pending', 'queued', 'processing', 'processed', 'failed', 'reversed', 'uncertain']
  });
});

// Stage 4: Payout history (org-isolated)
router.get('/history', authenticate, requireRoles('org_admin', 'finance'), (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  const statusFilter = req.query.status ? String(req.query.status).trim().toLowerCase() : null;
  let query = `
    SELECT
      pi.*,
      pr.run_code,
      pr.payroll_month,
      pr.payout_mode,
      pr.environment,
      pr.status AS run_status
    FROM payroll_items pi
    JOIN payroll_runs pr ON pr.id = pi.payroll_run_id
    WHERE pi.organization_id = ?
  `;
  const params = [orgId];
  if (statusFilter && statusFilter !== 'all') {
    query += ' AND LOWER(pi.status) = ?';
    params.push(statusFilter);
  }
  query += ' ORDER BY pi.id DESC LIMIT 200';

  const items = db.prepare(query).all(...params).map((row) => ({
    ...serializePayrollItem(row),
    run_code: row.run_code,
    payroll_month: row.payroll_month,
    payout_mode: row.payout_mode,
    environment: row.environment,
    run_status: row.run_status
  }));

  const events = db
    .prepare(`
      SELECT id, payroll_run_id, payroll_item_id, razorpay_payout_id, event_type, status, signature_verified, created_at
      FROM payout_events
      WHERE organization_id = ?
      ORDER BY id DESC
      LIMIT 100
    `)
    .all(orgId);

  res.json({
    mode: 'test',
    items,
    events
  });
});

async function syncSinglePayoutItem(orgId, item) {
  if (!item.razorpay_payout_id) {
    return { item: serializePayrollItem(item), synced: false, reason: 'No razorpay_payout_id recorded yet' };
  }
  const payout = await fetchPayout(item.razorpay_payout_id);
  const nextStatus = normalizeRazorpayPayoutStatus(payout.status);
  const failureReason = payout.failure_reason || payout.status_details?.description || null;

  db.prepare(`
    UPDATE payroll_items
    SET status = ?,
        utr = COALESCE(?, utr),
        failure_reason = ?,
        raw_response_json = ?,
        processed_at = CASE WHEN ? = 'processed' THEN COALESCE(processed_at, datetime('now')) ELSE processed_at END,
        updated_at = datetime('now')
    WHERE id = ? AND organization_id = ?
  `).run(
    nextStatus,
    payout.utr || null,
    failureReason,
    JSON.stringify(payout),
    nextStatus,
    item.id,
    orgId
  );

  db.prepare(`
    INSERT INTO payout_events (
      organization_id, payroll_run_id, payroll_item_id,
      razorpay_payout_id, event_type, status, payload_json
    ) VALUES (?, ?, ?, ?, 'api.payout.sync', ?, ?)
  `).run(orgId, item.payroll_run_id, item.id, item.razorpay_payout_id, nextStatus, JSON.stringify(payout));

  refreshRunAggregateStatus(orgId, item.payroll_run_id);

  const refreshed = db
    .prepare('SELECT * FROM payroll_items WHERE id = ? AND organization_id = ?')
    .get(item.id, orgId);
  return { item: serializePayrollItem(refreshed), synced: true };
}

// Stage 4: Refresh live payout statuses from RazorpayX API for a payroll run
router.post('/runs/:id/sync', authenticate, requireRoles('org_admin', 'finance'), async (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  const param = String(req.params.id).trim();
  const run = /^\d+$/.test(param)
    ? db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(Number(param), orgId)
    : db.prepare('SELECT * FROM payroll_runs WHERE run_code = ? AND organization_id = ?').get(param, orgId);

  if (!run) {
    return res.status(404).json({ detail: 'Payroll run not found in your organization.' });
  }

  const items = db
    .prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id')
    .all(run.id, orgId);

  const errors = [];
  for (const item of items) {
    if (!item.razorpay_payout_id) continue;
    try {
      await syncSinglePayoutItem(orgId, item);
    } catch (err) {
      const parsed = extractRazorpayError(err);
      errors.push({ itemId: item.id, payoutId: item.razorpay_payout_id, error: parsed.description });
    }
  }

  const updatedRun = db.prepare('SELECT * FROM payroll_runs WHERE id = ? AND organization_id = ?').get(run.id, orgId);
  const updatedItems = db
    .prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND organization_id = ? ORDER BY id')
    .all(run.id, orgId);

  res.json({
    mode: 'test',
    run: {
      ...updatedRun,
      status_counts: summarizeRunStatuses(updatedItems)
    },
    items: updatedItems.map(serializePayrollItem),
    sync_errors: errors
  });
});

// Stage 4: Refresh live status for an individual payout item
router.post('/items/:itemId/sync', authenticate, requireRoles('org_admin', 'finance'), async (req, res) => {
  const orgId = requireOrgContext(req, res);
  if (!orgId) return;

  const item = db
    .prepare('SELECT * FROM payroll_items WHERE id = ? AND organization_id = ?')
    .get(Number(req.params.itemId), orgId);

  if (!item) {
    return res.status(404).json({ detail: 'Payroll item not found in your organization.' });
  }

  try {
    const result = await syncSinglePayoutItem(orgId, item);
    res.json({ mode: 'test', ...result });
  } catch (err) {
    const parsed = extractRazorpayError(err);
    res.status(parsed.status || 502).json({ detail: parsed.description });
  }
});

function normalizeRazorpayPayoutStatus(rawStatus, eventName) {
  const s = String(rawStatus || '').trim().toLowerCase();
  const ev = String(eventName || '').trim().toLowerCase();
  if (s === 'rejected' || ev === 'payout.rejected') return 'failed';
  if (['queued', 'processing', 'processed', 'failed', 'reversed', 'cancelled', 'pending'].includes(s)) {
    return s;
  }
  if (ev.startsWith('payout.')) {
    const fromEv = ev.slice(7);
    if (['queued', 'processing', 'processed', 'failed', 'reversed', 'cancelled'].includes(fromEv)) {
      return fromEv;
    }
  }
  return s || 'processing';
}

// Stage 4: RazorpayX Webhook receiver with strict HMAC-SHA256 signature verification
function webhookHandler(req, res) {
  const secret = getWebhookSecret();
  if (!secret) {
    return res.status(503).json({
      detail: 'RAZORPAYX_WEBHOOK_SECRET is not configured on the server.'
    });
  }

  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const isValid = verifyWebhookSignature(rawBody, signature, secret);

  if (!isValid) {
    db.prepare(`
      INSERT INTO payout_events (event_type, status, signature_verified, payload_json)
      VALUES ('webhook.signature_invalid', 'rejected', 0, ?)
    `).run(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8'));
    return res.status(401).json({ detail: 'Invalid Razorpay webhook signature.' });
  }

  const body = req.body && typeof req.body === 'object'
    ? req.body
    : JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));

  const eventName = String(body.event || 'unknown');
  const payoutEntity = body.payload?.payout?.entity;

  if (!payoutEntity || !payoutEntity.id) {
    db.prepare(`
      INSERT INTO payout_events (event_type, signature_verified, payload_json)
      VALUES (?, 1, ?)
    `).run(`webhook.${eventName}`, JSON.stringify(body));
    return res.json({ received: true, matched: false, event: eventName });
  }

  const payoutId = String(payoutEntity.id);
  const nextStatus = normalizeRazorpayPayoutStatus(payoutEntity.status, eventName);
  const utr = payoutEntity.utr || null;
  const failureReason =
    payoutEntity.failure_reason ||
    payoutEntity.status_details?.description ||
    null;

  // Match by razorpay_payout_id first, then fallback to notes.payroll_item_id if webhook beat synchronous response
  let item = db
    .prepare('SELECT * FROM payroll_items WHERE razorpay_payout_id = ?')
    .get(payoutId);

  if (!item && payoutEntity.notes?.payroll_item_id && payoutEntity.notes?.organization_id) {
    item = db
      .prepare('SELECT * FROM payroll_items WHERE id = ? AND organization_id = ?')
      .get(Number(payoutEntity.notes.payroll_item_id), Number(payoutEntity.notes.organization_id));
  }

  if (!item) {
    db.prepare(`
      INSERT INTO payout_events (razorpay_payout_id, event_type, status, signature_verified, payload_json)
      VALUES (?, ?, ?, 1, ?)
    `).run(payoutId, `webhook.${eventName}`, nextStatus, JSON.stringify(body));
    return res.json({ received: true, matched: false, razorpay_payout_id: payoutId, status: nextStatus });
  }

  const updateTx = db.transaction(() => {
    db.prepare(`
      UPDATE payroll_items
      SET razorpay_payout_id = COALESCE(razorpay_payout_id, ?),
          status = ?,
          utr = COALESCE(?, utr),
          failure_reason = COALESCE(?, failure_reason),
          raw_response_json = ?,
          processed_at = CASE WHEN ? = 'processed' THEN COALESCE(processed_at, datetime('now')) ELSE processed_at END,
          updated_at = datetime('now')
      WHERE id = ? AND organization_id = ?
    `).run(
      payoutId,
      nextStatus,
      utr,
      failureReason,
      JSON.stringify(payoutEntity),
      nextStatus,
      item.id,
      item.organization_id
    );

    db.prepare(`
      INSERT INTO payout_events (
        organization_id, payroll_run_id, payroll_item_id,
        razorpay_payout_id, event_type, status, signature_verified, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      item.organization_id,
      item.payroll_run_id,
      item.id,
      payoutId,
      `webhook.${eventName}`,
      nextStatus,
      JSON.stringify(body)
    );

    refreshRunAggregateStatus(item.organization_id, item.payroll_run_id);
  });

  updateTx();

  res.json({
    received: true,
    matched: true,
    organization_id: item.organization_id,
    payroll_run_id: item.payroll_run_id,
    payroll_item_id: item.id,
    razorpay_payout_id: payoutId,
    status: nextStatus
  });
}

module.exports = {
  router,
  webhookHandler,
  registerBeneficiaryInRazorpayX,
  computeAggregateRunStatus,
  refreshRunAggregateStatus
};
