import test from 'node:test';
import assert from 'node:assert/strict';
import { createTotpUri, generateTotpCode, generateTotpSecret, verifyTotpCode } from '../src/services/totp.js';

test('TOTP follows RFC 6238 and rejects replayed or malformed codes', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(generateTotpCode(secret, 59, 8), '94287082');

  const now = 1_800_000_000;
  const code = generateTotpCode(secret, now);
  const counter = verifyTotpCode(secret, code, now, -1);
  assert.equal(counter, Math.floor(now / 30));
  assert.equal(verifyTotpCode(secret, code, now, counter), null);
  assert.equal(verifyTotpCode(secret, '12345', now), null);
  assert.equal(verifyTotpCode(secret, 'abcdef', now), null);
});

test('TOTP enrollment material is random and produces an authenticator URI', () => {
  const first = generateTotpSecret();
  const second = generateTotpSecret();
  assert.match(first, /^[A-Z2-7]{32}$/);
  assert.notEqual(first, second);
  assert.match(createTotpUri(first, 'cashier@example.test'), /^otpauth:\/\/totp\//);
  assert.match(createTotpUri(first, 'cashier@example.test'), /issuer=Kasir\+POS/);
});
