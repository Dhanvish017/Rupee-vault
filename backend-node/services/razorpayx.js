
const axios = require("axios");
const crypto = require("crypto");

const keyId = process.env.RAZORPAYX_KEY_ID;
const keySecret = process.env.RAZORPAYX_KEY_SECRET;

if (!keyId || !keySecret) {
  throw new Error("RazorpayX API credentials are missing from .env");
}

if (process.env.RAZORPAYX_MODE !== "test") {
  throw new Error("RazorpayX test mode is not enabled");
}

if (!keyId.startsWith("rzp_test_")) {
  throw new Error("Expected a Razorpay TEST Key ID");
}

const razorpayx = axios.create({
  baseURL: "https://api.razorpay.com/v1",
  auth: {
    username: keyId,
    password: keySecret
  },
  headers: {
    "Content-Type": "application/json"
  },
  timeout: 15000
});

function assertTestMode() {
  const mode = process.env.RAZORPAYX_MODE;
  const activeKeyId = process.env.RAZORPAYX_KEY_ID || "";
  if (mode !== "test") {
    throw new Error("RazorpayX TEST MODE ONLY enforced: RAZORPAYX_MODE must be 'test'.");
  }
  if (!activeKeyId.startsWith("rzp_test_") || activeKeyId.startsWith("rzp_live_")) {
    throw new Error("RazorpayX TEST MODE ONLY enforced: Live API keys are blocked.");
  }
}

function extractRazorpayError(error) {
  if (error?.response?.data?.error) {
    const err = error.response.data.error;
    return {
      status: error.response.status,
      code: err.code || "RAZORPAYX_API_ERROR",
      description: err.description || err.reason || error.message,
      raw: error.response.data
    };
  }
  return {
    status: error?.response?.status || 0,
    code: error?.code || "NETWORK_OR_TIMEOUT_ERROR",
    description: error?.message || "Unknown RazorpayX API error",
    raw: error?.response?.data || null
  };
}

async function testConnection() {
  assertTestMode();
  const response = await razorpayx.get("/contacts", {
    params: { count: 1 }
  });

  return response.data;
}

async function createContact({ name, email, contact, reference_id, notes }) {
  assertTestMode();
  const payload = {
    name: String(name).trim().slice(0, 50),
    type: "employee"
  };
  if (email) payload.email = String(email).trim().toLowerCase();
  if (contact) {
    const cleanPhone = String(contact).replace(/[^\d+]/g, "");
    if (cleanPhone.length >= 8 && cleanPhone.length <= 15) {
      payload.contact = cleanPhone;
    }
  }
  if (reference_id) payload.reference_id = String(reference_id).slice(0, 40);
  if (notes && typeof notes === "object") payload.notes = notes;

  const response = await razorpayx.post("/contacts", payload);
  return response.data;
}

async function getContact(contactId) {
  assertTestMode();
  const response = await razorpayx.get(`/contacts/${encodeURIComponent(contactId)}`);
  return response.data;
}

async function createBankFundAccount({ contact_id, name, ifsc, account_number }) {
  assertTestMode();
  const payload = {
    contact_id: String(contact_id).trim(),
    account_type: "bank_account",
    bank_account: {
      name: String(name).trim().slice(0, 120),
      ifsc: String(ifsc).trim().toUpperCase(),
      account_number: String(account_number).trim()
    }
  };
  const response = await razorpayx.post("/fund_accounts", payload);
  return response.data;
}

async function getFundAccount(fundAccountId) {
  assertTestMode();
  const response = await razorpayx.get(`/fund_accounts/${encodeURIComponent(fundAccountId)}`);
  return response.data;
}

function getSourceAccountNumber() {
  return String(process.env.RAZORPAYX_ACCOUNT_NUMBER || "").trim();
}

function isUncertainError(error) {
  if (!error) return false;
  if (!error.response) return true; // Timeout, ECONNRESET, network drop -> payout outcome unknown
  return Number(error.response.status) >= 500;
}

async function createPayout({
  fund_account_id,
  amountPaise,
  mode = "IMPS",
  reference_id,
  narration = "Salary Payout TEST",
  idempotencyKey,
  notes
}) {
  assertTestMode();

  const sourceAccountNumber = getSourceAccountNumber();
  if (!sourceAccountNumber) {
    const err = new Error(
      "RAZORPAYX_ACCOUNT_NUMBER is missing from .env. Add your RazorpayX Test Mode virtual/current account number to execute payouts."
    );
    err.statusCode = 400;
    err.code = "RAZORPAYX_ACCOUNT_NUMBER_MISSING";
    throw err;
  }

  if (!fund_account_id) {
    const err = new Error("fund_account_id is required to initiate a RazorpayX payout.");
    err.statusCode = 400;
    throw err;
  }

  if (!Number.isInteger(Number(amountPaise)) || Number(amountPaise) < 100) {
    const err = new Error("Payout amount must be an integer >= 100 paise (INR 1.00).");
    err.statusCode = 400;
    throw err;
  }

  if (!idempotencyKey) {
    const err = new Error("Unique idempotencyKey is required for payout execution.");
    err.statusCode = 400;
    throw err;
  }

  const payload = {
    account_number: sourceAccountNumber,
    fund_account_id: String(fund_account_id).trim(),
    amount: Number(amountPaise),
    currency: "INR",
    mode: String(mode || "IMPS").toUpperCase(),
    purpose: "salary",
    queue_if_low_balance: true,
    reference_id: reference_id ? String(reference_id).slice(0, 40) : undefined,
    narration: String(narration || "Salary Payout TEST").slice(0, 30),
    notes: {
      environment: "test",
      ...(notes && typeof notes === "object" ? notes : {})
    }
  };

  const response = await razorpayx.post("/payouts", payload, {
    headers: {
      "X-Payout-Idempotency": String(idempotencyKey)
    }
  });
  return response.data;
}

async function fetchPayout(payoutId) {
  assertTestMode();
  const response = await razorpayx.get(`/payouts/${encodeURIComponent(payoutId)}`);
  return response.data;
}

function getWebhookSecret() {
  return String(
    process.env.RAZORPAYX_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || ""
  ).trim();
}

function verifyWebhookSignature(rawBody, signature, overrideSecret) {
  const secret = overrideSecret || getWebhookSecret();
  if (!secret || !signature || !rawBody) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8"))
    .digest("hex");

  const sigBuf = Buffer.from(String(signature).trim(), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

module.exports = {
  razorpayx,
  assertTestMode,
  extractRazorpayError,
  isUncertainError,
  getSourceAccountNumber,
  getWebhookSecret,
  verifyWebhookSignature,
  testConnection,
  createContact,
  getContact,
  createBankFundAccount,
  getFundAccount,
  createPayout,
  fetchPayout
};
