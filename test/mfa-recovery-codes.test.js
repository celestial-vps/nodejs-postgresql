import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMfaRecoveryCodes, hashMfaRecoveryCode } from '../src/services/mfa-recovery-codes.js';

test('recovery codes are unique, formatted, and hash consistently', () => {
  const codes = generateMfaRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) {
    assert.match(code, /^[A-F0-9]{6}(?:-[A-F0-9]{6}){3}$/);
    assert.equal(hashMfaRecoveryCode(code), hashMfaRecoveryCode(code.toLowerCase()));
    assert.equal(hashMfaRecoveryCode(code).length, 64);
  }
});

test('recovery code hashing rejects malformed codes', () => {
  assert.equal(hashMfaRecoveryCode('123456'), null);
  assert.equal(hashMfaRecoveryCode('ABCDEF-123456'), null);
  assert.equal(hashMfaRecoveryCode(null), null);
});
