import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

function key() {
  const value = Buffer.from(config.marketplace.tokenEncryptionKey ?? '', 'base64');
  if (value.length !== 32) {
    throw new AppError(503, 'MARKETPLACE_TOKEN_ENCRYPTION_UNAVAILABLE', 'MARKETPLACE_TOKEN_ENCRYPTION_KEY harus berupa base64 dari 32 byte');
  }
  return value;
}

export function encryptMarketplaceToken(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

export function decryptMarketplaceToken(value) {
  try {
    const [version, iv, tag, ciphertext, ...extra] = String(value).split('.');
    if (version !== 'v1' || !iv || !tag || !ciphertext || extra.length) throw new Error('invalid encrypted token');
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(500, 'MARKETPLACE_TOKEN_UNREADABLE', 'Token marketplace tidak dapat dibuka; periksa kunci enkripsi');
  }
}
