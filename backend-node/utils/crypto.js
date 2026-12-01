const crypto = require('crypto');

const ALGO = 'aes-256-gcm';

function getKey() {
  const secret =
    process.env.BANK_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    '30582b885c765f51c06c18f3f4f1b7ae56ab34447dab5da9d065d7651229b4a0';
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function encryptText(plainText) {
  const value = String(plainText ?? '').trim();
  if (!value) return '';
  if (value.startsWith('v1:')) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptText(cipherPayload) {
  const value = String(cipherPayload ?? '').trim();
  if (!value) return '';
  if (!value.startsWith('v1:')) return value;
  const parts = value.split(':');
  if (parts.length !== 4) {
    throw new Error('Invalid encrypted payload format');
  }
  const [, ivHex, tagHex, encHex] = parts;
  const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

function maskAccountNumber(accountNumber) {
  const str = String(accountNumber ?? '').trim();
  if (!str) return '';
  if (str.startsWith('••••') || str.startsWith('****')) {
    return `••••${str.slice(-4)}`;
  }
  const last4 = str.slice(-4);
  return `••••${last4}`;
}

function isMaskedAccount(value) {
  const str = String(value ?? '').trim();
  return str.startsWith('••••') || str.startsWith('****') || /^x+\d{4}$/i.test(str);
}

module.exports = {
  encryptText,
  decryptText,
  maskAccountNumber,
  isMaskedAccount
};
