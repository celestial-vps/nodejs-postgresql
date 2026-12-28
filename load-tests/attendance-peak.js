// 08:00 clock-in peak: every employee checks in once within a few minutes. Each VU is one employee with its own
// token, taken from a JSON file (an array of access tokens). A second check-in the same day returns 409
// HR_ALREADY_CHECKED_IN; that is counted separately so a re-run on the same day does not look like an outage.
//
//   k6 run -e EMPLOYEE_TOKENS_FILE=./employee-tokens.json load-tests/attendance-peak.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';
import { API, authHeaders, required } from './lib/config.js';

const tokens = new SharedArray('employee tokens', () => {
  const list = JSON.parse(open(required('EMPLOYEE_TOKENS_FILE')));
  if (!Array.isArray(list) || !list.length) throw new Error('EMPLOYEE_TOKENS_FILE must be a non-empty JSON array');
  return list;
});
const alreadyCheckedIn = new Counter('attendance_already_checked_in');

// Office coordinates; employees are spread a few metres around it so geofencing (if enabled) accepts them.
const latitude = Number(__ENV.OFFICE_LAT || -6.2);
const longitude = Number(__ENV.OFFICE_LNG || 106.816666);

export const options = {
  scenarios: {
    clock_in_0800: {
      executor: 'per-vu-iterations',
      vus: tokens.length,
      iterations: 1,
      // Everyone arrives within this window (default 5 minutes, like a shift start).
      maxDuration: __ENV.WINDOW || '5m'
    }
  },
  thresholds: {
    'http_req_duration{name:POST check-in}': ['p(95)<500'],
    'checks{check:check-in recorded}': ['rate>0.99']
  }
};

export default function () {
  const token = tokens[(__VU - 1) % tokens.length];
  // Spread arrivals across the first part of the window instead of all VUs firing in the same millisecond.
  const spreadSeconds = Number(__ENV.SPREAD_SECONDS || 120);
  sleepRandom(spreadSeconds);
  const response = http.post(`${API}/hris/me/attendance/check-in`, JSON.stringify({
    latitude: latitude + (Math.random() - 0.5) * 0.0002,
    longitude: longitude + (Math.random() - 0.5) * 0.0002
  }), { headers: authHeaders(token), tags: { name: 'POST check-in' } });
  if (response.status === 409) alreadyCheckedIn.add(1);
  check(response, { 'check-in recorded': (r) => r.status === 200 || r.status === 201 || r.status === 409 });
}

function sleepRandom(maxSeconds) {
  sleep(Math.random() * maxSeconds);
}
