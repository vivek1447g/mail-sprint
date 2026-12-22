import crypto from 'crypto';

const FALLBACK_SECRET = 'auto-mailer-fallback-secret-key-change-me';
let warnedFallback = false;

function getKey() {
  const secret = process.env.ENCRYPTION_SECRET || '';
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('ENCRYPTION_SECRET must be set in production.');
    }
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn(
        '[security] ENCRYPTION_SECRET is not set; using a development fallback key.'
      );
    }
    return crypto.createHash('sha256').update(FALLBACK_SECRET).digest();
  }
  return crypto.createHash('sha256').update(String(secret)).digest();
}

export function encryptSecret(plainText) {
  if (!plainText || typeof plainText !== 'string') return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText) {
  if (!cipherText || typeof cipherText !== 'string') return '';
  const parts = cipherText.split(':');
  if (parts.length !== 3) return '';

  const [ivHex, tagHex, dataHex] = parts;
  if (!/^[0-9a-fA-F]+$/.test(ivHex) || !/^[0-9a-fA-F]+$/.test(tagHex)) {
    return '';
  }
  if (dataHex.length > 0 && !/^[0-9a-fA-F]+$/.test(dataHex)) {
    return '';
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  if (iv.length !== 12 || authTag.length !== 16) return '';

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}
