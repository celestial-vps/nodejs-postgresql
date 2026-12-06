import { createHash, randomBytes } from 'node:crypto';

const normalizedCodePattern = /^[A-F0-9]{24}$/;

export function generateMfaRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () =>
    randomBytes(12).toString('hex').toUpperCase().match(/.{6}/g).join('-')
  );
}

export function hashMfaRecoveryCode(code) {
  if (typeof code !== 'string') return null;
  const normalized = code.trim().replace(/[-\s]/g, '').toUpperCase();
  if (!normalizedCodePattern.test(normalized)) return null;
  return createHash('sha256').update(normalized).digest('hex');
}
