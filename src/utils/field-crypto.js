import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from './errors.js';

/**
 * Column-level encryption for personal identifiers (NIK, NPWP, NITKU).
 *
 * - Values are stored as `enc:v1.<iv>.<tag>.<ciphertext>` (AES-256-GCM, random IV), so equal numbers do not
 *   produce equal ciphertexts and tampering is detected.
 * - A blind index (HMAC-SHA256 with a separate key) allows exact-match lookups such as "find the vendor with this
 *   NPWP" without decrypting every row. It cannot support partial (LIKE) search.
 * - Plain digits written before encryption was introduced are returned as-is, so the backfill
 *   (scripts/encrypt-tax-identity.js) can run after the code is deployed.
 *
 * Keys: DATA_ENCRYPTION_KEY and DATA_BLIND_INDEX_KEY, each base64 of 32 bytes. Production refuses to start without
 * them (see env.js). Elsewhere a key is derived from JWT_ACCESS_SECRET so development and tests work unconfigured;
 * data written that way cannot be read with real keys later.
 */
const PREFIX = 'enc:v1.';

function resolveKey(base64Key, purpose) {
  if (base64Key) {
    const key = Buffer.from(base64Key, 'base64');
    if (key.length !== 32) throw new AppError(503, 'DATA_ENCRYPTION_KEY_INVALID', `${purpose} harus base64 dari 32 byte`);
    return key;
  }
  return Buffer.from(hkdfSync('sha256', config.JWT_ACCESS_SECRET, 'retail-pos-dev-field-crypto', purpose, 32));
}

let keys;
function getKeys() {
  keys ??= {
    encryption: resolveKey(config.DATA_ENCRYPTION_KEY, 'DATA_ENCRYPTION_KEY'),
    blindIndex: resolveKey(config.DATA_BLIND_INDEX_KEY, 'DATA_BLIND_INDEX_KEY')
  };
  return keys;
}

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

/** Encrypts a value; null/empty stays null, already-encrypted values are returned unchanged. */
export function encryptField(value) {
  if (value === null || value === undefined || value === '') return null;
  if (isEncrypted(value)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKeys().encryption, iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64')).join('.');
}

/** Decrypts a stored value; plain (not yet backfilled) values and null pass through. */
export function decryptField(value) {
  if (!isEncrypted(value)) return value ?? null;
  try {
    const [iv, tag, ciphertext, ...extra] = value.slice(PREFIX.length).split('.');
    if (!iv || !tag || !ciphertext || extra.length) throw new Error('malformed');
    const decipher = createDecipheriv('aes-256-gcm', getKeys().encryption, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new AppError(500, 'ENCRYPTED_FIELD_UNREADABLE', 'Data terenkripsi tidak dapat dibuka; periksa DATA_ENCRYPTION_KEY');
  }
}

/** Deterministic lookup hash of a plain value (hex), or null. */
export function blindIndex(value) {
  if (value === null || value === undefined || value === '') return null;
  const plain = isEncrypted(value) ? decryptField(value) : String(value);
  return createHmac('sha256', getKeys().blindIndex).update(plain).digest('hex');
}

/** Tax identity columns that are encrypted, and the ones that also get a blind index. */
export const ENCRYPTED_TAX_FIELDS = Object.freeze(['npwp', 'nik', 'nitku']);
const INDEXED = { npwp: 'npwpHash', nik: 'nikHash' };

/**
 * Prepares customer/vendor values for writing: encrypts NPWP/NIK/NITKU present in `values` and sets the matching
 * hash columns. Keys absent from `values` are left alone, so partial updates keep stored data.
 */
export function encryptTaxIdentity(values) {
  const result = { ...values };
  for (const field of ENCRYPTED_TAX_FIELDS) {
    if (!(field in values)) continue;
    result[field] = encryptField(values[field]);
    if (INDEXED[field]) result[INDEXED[field]] = blindIndex(values[field]);
  }
  return result;
}

/** Decrypts NPWP/NIK/NITKU on a plain row (for raw queries that bypass model getters). */
export function decryptTaxIdentity(row) {
  if (!row) return row;
  const result = { ...row };
  for (const field of ENCRYPTED_TAX_FIELDS) if (field in result) result[field] = decryptField(result[field]);
  delete result.npwpHash;
  delete result.nikHash;
  return result;
}

/** Test hook: forget cached keys after changing config. */
export function resetFieldCryptoKeys() {
  keys = undefined;
}
