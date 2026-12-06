import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptMfaSecret, encryptMfaSecret } from '../src/services/mfa-secret-crypto.js';

const key = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

test('MFA secrets are encrypted with authenticated encryption at rest', () => {
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const encrypted = encryptMfaSecret(secret, key);
  assert.notEqual(encrypted, secret);
  assert.equal(encryptMfaSecret(secret, key) === encrypted, false);
  assert.equal(decryptMfaSecret(encrypted, key), secret);
  assert.throws(() => decryptMfaSecret(encrypted, Buffer.alloc(32, 1).toString('base64')), {
    code: 'MFA_SECRET_UNREADABLE'
  });
});

test('MFA secret encryption rejects missing or invalid keys', () => {
  assert.throws(() => encryptMfaSecret('totp-secret', ''), { code: 'MFA_ENCRYPTION_UNAVAILABLE' });
  assert.throws(() => encryptMfaSecret('totp-secret', 'not-a-32-byte-key'), { code: 'MFA_ENCRYPTION_INVALID' });
});
