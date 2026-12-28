import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { config } from '../src/config/env.js';
import { userOrIpKey } from '../src/middleware/rate-limit.js';

const request = (authorization, ip = '203.0.113.7') => ({ ip, headers: authorization ? { authorization } : {} });
const token = (payload, { secret = config.JWT_ACCESS_SECRET, ...options } = {}) =>
  jwt.sign(payload, secret, { expiresIn: '5m', issuer: 'retail-pos', ...options });

test('a validly signed access token is limited per user, whatever IP it comes from', () => {
  const first = userOrIpKey(request(`Bearer ${token({ sub: 'user-1', sid: 'a' })}`, '203.0.113.7'));
  const second = userOrIpKey(request(`Bearer ${token({ sub: 'user-1', sid: 'b' })}`, '198.51.100.9'));
  assert.equal(first, 'user:user-1');
  assert.equal(second, 'user:user-1');
});

test('cashiers behind the same store IP get separate buckets', () => {
  assert.notEqual(
    userOrIpKey(request(`Bearer ${token({ sub: 'cashier-1' })}`)),
    userOrIpKey(request(`Bearer ${token({ sub: 'cashier-2' })}`))
  );
});

test('anonymous, forged, expired and non-access tokens fall back to the IP', () => {
  assert.equal(userOrIpKey(request()), 'ip:203.0.113.7');
  assert.equal(userOrIpKey(request(`Bearer ${token({ sub: 'x' }, { secret: 'not-the-server-secret-but-long-enough' })}`)), 'ip:203.0.113.7');
  assert.equal(userOrIpKey(request(`Bearer ${token({ sub: 'x' }, { expiresIn: -10 })}`)), 'ip:203.0.113.7');
  assert.equal(userOrIpKey(request(`Bearer ${token({ sub: 'x' }, { issuer: 'retail-pos-mfa' })}`)), 'ip:203.0.113.7');
  assert.equal(userOrIpKey(request('Bearer not-a-jwt')), 'ip:203.0.113.7');
  assert.equal(userOrIpKey(request('Basic dXNlcjpwYXNz')), 'ip:203.0.113.7');
});
