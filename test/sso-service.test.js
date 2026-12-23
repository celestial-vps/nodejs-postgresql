import test from 'node:test';
import assert from 'node:assert/strict';
import { SsoLoginResult, SsoLoginState } from '../src/config/models.js';
import { createSsoService } from '../src/services/sso-service.js';

const db = { async query(sql) { throw new Error(`Unexpected query: ${sql}`); } };

/** One-time rows (states and exchange results) are read with findOne and consumed with destroy. */
function stubOneTimeRows(t, model, row) {
  t.mock.method(model, 'findOne', async () => row);
  t.mock.method(model, 'destroy', async () => (row ? 1 : 0));
}

test('a valid, unexpired state passes the state check and moves on to the authorization code', async (t) => {
  stubOneTimeRows(t, SsoLoginState, { nonce: 'nonce-1' });
  const service = createSsoService({ db });
  await assert.rejects(
    service.complete('google', { state: 'state-value' }),
    (error) => error.code === 'SSO_AUTHORIZATION_FAILED',
  );
});
test('an unknown or expired state is rejected', async (t) => {
  stubOneTimeRows(t, SsoLoginState, null);
  const service = createSsoService({ db });
  await assert.rejects(service.complete('google', { state: 'state-value', code: 'x' }), (error) => error.code === 'SSO_STATE_EXPIRED');
});
test('a state consumed by a concurrent callback is rejected', async (t) => {
  t.mock.method(SsoLoginState, 'findOne', async () => ({ nonce: 'nonce-1' }));
  t.mock.method(SsoLoginState, 'destroy', async () => 0);
  const service = createSsoService({ db });
  await assert.rejects(service.complete('google', { state: 'state-value', code: 'x' }), (error) => error.code === 'SSO_STATE_EXPIRED');
});
test('an exchange code that matches a stored result is accepted and its payload decrypted', async (t) => {
  stubOneTimeRows(t, SsoLoginResult, { encrypted_result: 'not-a-valid-ciphertext' });
  const service = createSsoService({ db });
  // The stored payload is deliberately invalid: reaching decryption proves the lookup found the row.
  await assert.rejects(service.exchange('c'.repeat(43)), (error) => error.code === 'SSO_RESULT_DECRYPTION_FAILED');
});
test('an unknown exchange code is rejected', async (t) => {
  stubOneTimeRows(t, SsoLoginResult, null);
  const service = createSsoService({ db });
  await assert.rejects(service.exchange('c'.repeat(43)), (error) => error.code === 'SSO_EXCHANGE_CODE_EXPIRED');
});
