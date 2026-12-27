import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blindIndex, decryptField, decryptTaxIdentity, encryptField, encryptTaxIdentity, isEncrypted
} from '../src/utils/field-crypto.js';

const NIK = '3201010101900001';
const NPWP = '0123456789012345';

test('encrypts with a random IV and decrypts back', () => {
  const first = encryptField(NIK);
  const second = encryptField(NIK);
  assert.ok(isEncrypted(first));
  assert.notEqual(first, second, 'same NIK must not give the same ciphertext');
  assert.ok(!first.includes(NIK));
  assert.equal(decryptField(first), NIK);
  assert.equal(decryptField(second), NIK);
});

test('null and empty stay null; plain legacy values pass through decrypt; encrypt is idempotent', () => {
  assert.equal(encryptField(null), null);
  assert.equal(encryptField(''), null);
  assert.equal(decryptField(null), null);
  assert.equal(decryptField(NPWP), NPWP);
  const encrypted = encryptField(NPWP);
  assert.equal(encryptField(encrypted), encrypted);
});

test('tampered ciphertext is rejected', () => {
  const encrypted = encryptField(NIK);
  const parts = encrypted.split('.');
  parts[3] = Buffer.from('99999999').toString('base64');
  assert.throws(() => decryptField(parts.join('.')), (error) => error.code === 'ENCRYPTED_FIELD_UNREADABLE');
});

test('blind index is deterministic, differs per value and matches across plain/encrypted input', () => {
  assert.equal(blindIndex(NPWP), blindIndex(NPWP));
  assert.notEqual(blindIndex(NPWP), blindIndex(NIK));
  assert.equal(blindIndex(encryptField(NPWP)), blindIndex(NPWP));
  assert.match(blindIndex(NPWP), /^[0-9a-f]{64}$/);
  assert.equal(blindIndex(null), null);
});

test('encryptTaxIdentity only touches provided fields and sets hashes; decryptTaxIdentity reverses it', () => {
  const written = encryptTaxIdentity({ name: 'PT Contoh', npwp: NPWP, nik: null, nitku: `${NPWP}000001` });
  assert.equal(written.name, 'PT Contoh');
  assert.ok(isEncrypted(written.npwp));
  assert.ok(isEncrypted(written.nitku));
  assert.equal(written.nik, null);
  assert.equal(written.nikHash, null);
  assert.equal(written.npwpHash, blindIndex(NPWP));
  assert.deepEqual(encryptTaxIdentity({ name: 'only name' }), { name: 'only name' }, 'partial updates keep stored tax data');
  assert.deepEqual(decryptTaxIdentity(written), { name: 'PT Contoh', npwp: NPWP, nik: null, nitku: `${NPWP}000001` });
});
