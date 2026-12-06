import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

function encryptionKey(encoded = config.mfaEncryptionKey) {
  if (!encoded) {
    throw new AppError(503, 'MFA_ENCRYPTION_UNAVAILABLE', 'MFA_ENCRYPTION_KEY belum dikonfigurasi');
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) {
    throw new AppError(500, 'MFA_ENCRYPTION_INVALID', 'MFA_ENCRYPTION_KEY harus berupa base64 dari 32 byte');
  }
  return key;
}

export function encryptMfaSecret(secret, encodedKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(encodedKey), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

export function decryptMfaSecret(value, encodedKey) {
  try {
    const [version, iv, tag, encrypted, ...extra] = value.split('.');
    if (version !== 'v1' || !iv || !tag || !encrypted || extra.length) throw new Error('Invalid encrypted TOTP secret');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(encodedKey), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted, 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(500, 'MFA_SECRET_UNREADABLE', 'TOTP secret cannot be decrypted; verify MFA_ENCRYPTION_KEY');
  }
}
