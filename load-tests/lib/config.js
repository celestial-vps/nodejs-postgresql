// Shared settings for the k6 scripts. Values come from `k6 run -e NAME=value` or the environment.
import { fail } from 'k6';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');

// Same rule as scripts/inventory-load-runner.js: load is only sent to a local API unless explicitly allowed
// (e.g. a staging environment you own). Never point this at production.
const host = BASE_URL.replace(/^https?:\/\//, '').split(/[/:]/)[0];
const isLocal = LOCAL_HOSTS.includes(host) || BASE_URL.includes('://[::1]');
if (!isLocal && __ENV.ALLOW_REMOTE_TARGET !== 'true') {
  fail(`BASE_URL ${BASE_URL} is not local. Set ALLOW_REMOTE_TARGET=true only for a staging environment you own.`);
}

export const API = `${BASE_URL}/api/v1`;

export function required(name) {
  const value = __ENV[name];
  if (!value) fail(`Set ${name} (see load-tests/README.md)`);
  return value;
}

export function authHeaders(token, extra = {}) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...extra };
}

/** UTC date (YYYY-MM-DD) n days before today. */
export function isoDateDaysAgo(days) {
  const date = new Date(Date.now() - days * 86400000);
  return date.toISOString().slice(0, 10);
}
