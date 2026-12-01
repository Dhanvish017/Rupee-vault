const { db } = require('../db');
const { encryptText, maskAccountNumber, isMaskedAccount } = require('../utils/crypto');

const DESIGNATION_SALARY_RUPEES = {
  T1: 18000,
  T2: 23000,
  T3: 25000,
  L1: 25000,
  L2: 28000,
  L3: 32000,
  E1: 30000,
  E2: 40000,
  E3: 50000
};

const TITLE_TO_GRADE = {
  'trainee': 'T1',
  'junior trainee': 'T1',
  'associate': 'T2',
  'junior engineer': 'T3',
  'lead': 'L1',
  'team lead': 'L2',
  'senior lead': 'L3',
  'engineer': 'E1',
  'software engineer': 'E1',
  'senior engineer': 'E2',
  'senior software engineer': 'E2',
  'principal engineer': 'E3',
  'engineering manager': 'E3',
  'staff engineer': 'E3'
};

function resolveDesignationSalary(designation) {
  const raw = String(designation || '').trim();
  const upper = raw.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(DESIGNATION_SALARY_RUPEES, upper)) {
    return {
      designationCode: upper,
      salaryRupees: DESIGNATION_SALARY_RUPEES[upper],
      salaryPaise: DESIGNATION_SALARY_RUPEES[upper] * 100
    };
  }
  const lower = raw.toLowerCase();
  const mappedGrade = TITLE_TO_GRADE[lower];
  if (mappedGrade && DESIGNATION_SALARY_RUPEES[mappedGrade]) {
    return {
      designationCode: mappedGrade,
      salaryRupees: DESIGNATION_SALARY_RUPEES[mappedGrade],
      salaryPaise: DESIGNATION_SALARY_RUPEES[mappedGrade] * 100
    };
  }
  return {
    designationCode: raw || 'UNASSIGNED',
    salaryRupees: 0,
    salaryPaise: 0
  };
}

function serializeBeneficiary(row) {
  if (!row) return null;
  const resolved = resolveDesignationSalary(row.designation);
  return {
    id: row.id,
    organization_id: row.organization_id,
    user_id: row.user_id,
    company_employee_id: row.company_employee_id,
    serial_no: row.serial_no,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    department: row.department,
    designation: row.designation,
    designation_grade: resolved.designationCode,
    salary_paise: row.salary_paise > 0 ? row.salary_paise : resolved.salaryPaise,
    account_holder_name: row.account_holder_name,
    account_number_masked: row.account_last4 ? `••••${row.account_last4}` : '',
    account_last4: row.account_last4,
    ifsc_code: row.ifsc_code,
    bank_name: row.bank_name,
    razorpay_contact_id: row.razorpay_contact_id,
    razorpay_fund_account_id: row.razorpay_fund_account_id,
    registration_status: row.registration_status,
    registration_error: row.registration_error,
    registered_at: row.registered_at,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function upsertEmployeeBeneficiary(orgId, input) {
  const email = String(input.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Employee email is required');
  }
  const fullName = String(input.full_name || input.name || '').trim();
  if (!fullName) {
    throw new Error('Employee name is required');
  }
  const designation = String(input.designation || '').trim();
  const { salaryPaise } = resolveDesignationSalary(designation);
  const rawAcct = String(input.account_number || input.accountNumber || '').trim();
  const ifsc = String(input.ifsc_code || input.ifsc || '').trim().toUpperCase();
  const bankName = String(input.bank_name || input.bankName || '').trim();
  const holderName = String(input.account_holder_name || fullName).trim();
  const serialNo = input.serial_no || input.serialNo || input.empId || null;
  const department = String(input.department || input.role || '').trim();
  const phone = input.phone ? String(input.phone).trim() : null;
  const userId = input.user_id ? Number(input.user_id) : null;
  const companyEmpId = input.company_employee_id ? String(input.company_employee_id) : null;

  const existing = db
    .prepare('SELECT * FROM employee_beneficiaries WHERE organization_id = ? AND email = ?')
    .get(orgId, email);

  let accountEnc = existing ? existing.account_number_enc : '';
  let accountLast4 = existing ? existing.account_last4 : '';
  let bankDetailsChanged = false;

  if (rawAcct && !isMaskedAccount(rawAcct)) {
    const cleanDigits = rawAcct.replace(/\s+/g, '');
    if (!/^\d{9,18}$/.test(cleanDigits)) {
      throw new Error('Bank account number must be 9 to 18 digits');
    }
    const newLast4 = cleanDigits.slice(-4);
    const newEnc = encryptText(cleanDigits);
    if (existing && (existing.account_last4 !== newLast4 || existing.ifsc_code !== ifsc)) {
      bankDetailsChanged = true;
    }
    accountEnc = newEnc;
    accountLast4 = newLast4;
  }

  if (ifsc && existing && existing.ifsc_code && existing.ifsc_code !== ifsc) {
    bankDetailsChanged = true;
  }

  if (!existing && !accountEnc) {
    throw new Error('Bank account number is required for beneficiary creation');
  }

  const finalSalaryPaise =
    Number(input.salary_paise) > 0
      ? Number(input.salary_paise)
      : Number(input.salaryPaise) > 0
        ? Number(input.salaryPaise)
        : salaryPaise;

  if (existing) {
    db.prepare(`
      UPDATE employee_beneficiaries
      SET user_id = COALESCE(?, user_id),
          company_employee_id = COALESCE(?, company_employee_id),
          serial_no = COALESCE(?, serial_no),
          full_name = ?,
          phone = COALESCE(?, phone),
          department = COALESCE(NULLIF(?, ''), department),
          designation = COALESCE(NULLIF(?, ''), designation),
          salary_paise = CASE WHEN ? > 0 THEN ? ELSE salary_paise END,
          account_holder_name = ?,
          account_number_enc = ?,
          account_last4 = ?,
          ifsc_code = COALESCE(NULLIF(?, ''), ifsc_code),
          bank_name = COALESCE(NULLIF(?, ''), bank_name),
          razorpay_fund_account_id = CASE WHEN ? = 1 THEN NULL ELSE razorpay_fund_account_id END,
          registration_status = CASE WHEN ? = 1 THEN 'pending' ELSE registration_status END,
          registration_error = CASE WHEN ? = 1 THEN NULL ELSE registration_error END,
          updated_at = datetime('now')
      WHERE id = ? AND organization_id = ?
    `).run(
      userId,
      companyEmpId,
      serialNo,
      fullName,
      phone,
      department,
      designation,
      finalSalaryPaise,
      finalSalaryPaise,
      holderName,
      accountEnc,
      accountLast4,
      ifsc,
      bankName,
      bankDetailsChanged ? 1 : 0,
      bankDetailsChanged ? 1 : 0,
      bankDetailsChanged ? 1 : 0,
      existing.id,
      orgId
    );

    const updated = db
      .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
      .get(existing.id, orgId);
    return serializeBeneficiary(updated);
  }

  const insert = db.prepare(`
    INSERT INTO employee_beneficiaries (
      organization_id, user_id, company_employee_id, serial_no,
      full_name, email, phone, department, designation, salary_paise,
      account_holder_name, account_number_enc, account_last4, ifsc_code, bank_name,
      registration_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `).run(
    orgId,
    userId,
    companyEmpId,
    serialNo,
    fullName,
    email,
    phone,
    department,
    designation || 'E1',
    finalSalaryPaise,
    holderName,
    accountEnc,
    accountLast4,
    ifsc,
    bankName
  );

  const created = db
    .prepare('SELECT * FROM employee_beneficiaries WHERE id = ? AND organization_id = ?')
    .get(insert.lastInsertRowid, orgId);
  return serializeBeneficiary(created);
}

function syncCompanyEmployeeRecord(orgId, recordId, rawData) {
  if (!rawData || !rawData.email || !rawData.accountNumber || !rawData.ifsc) {
    return rawData;
  }

  const ben = upsertEmployeeBeneficiary(orgId, {
    company_employee_id: recordId,
    serial_no: rawData.serialNo || rawData.empId,
    name: rawData.name,
    email: rawData.email,
    department: rawData.department || rawData.role,
    designation: rawData.designation,
    accountNumber: rawData.accountNumber,
    ifsc: rawData.ifsc,
    bankName: rawData.bankName,
    salaryPaise: rawData.salaryPaise
  });

  const maskedPayload = {
    ...rawData,
    id: String(recordId),
    accountNumber: ben.account_number_masked,
    accountLast4: ben.account_last4,
    beneficiaryId: ben.id,
    razorpayContactId: ben.razorpay_contact_id || undefined,
    razorpayFundAccountId: ben.razorpay_fund_account_id || undefined,
    registrationStatus: ben.registration_status
  };

  return maskedPayload;
}

function syncOrgEmployees(orgId) {
  const rows = db
    .prepare("SELECT id, record_id, data FROM new_ui_records WHERE organization_id = ? AND collection = 'employees'")
    .all(orgId);

  for (const row of rows) {
    let parsed;
    try {
      parsed = JSON.parse(row.data);
    } catch {
      continue;
    }
    if (!parsed || !parsed.email || !parsed.accountNumber || !parsed.ifsc) continue;

    // Ensure row exists in employee_beneficiaries and mask plaintext accountNumber in new_ui_records
    const existing = db
      .prepare('SELECT id, account_last4 FROM employee_beneficiaries WHERE organization_id = ? AND email = ?')
      .get(orgId, String(parsed.email).trim().toLowerCase());

    if (!existing || !isMaskedAccount(parsed.accountNumber)) {
      const masked = syncCompanyEmployeeRecord(orgId, row.record_id, parsed);
      db.prepare("UPDATE new_ui_records SET data = ?, updated_at = datetime('now') WHERE id = ?")
        .run(JSON.stringify(masked), row.id);
    }
  }
}

module.exports = {
  DESIGNATION_SALARY_RUPEES,
  resolveDesignationSalary,
  serializeBeneficiary,
  upsertEmployeeBeneficiary,
  syncCompanyEmployeeRecord,
  syncOrgEmployees
};
