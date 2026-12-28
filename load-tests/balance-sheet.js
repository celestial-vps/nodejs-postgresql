// Month-end reporting: finance users pulling the balance sheet (and the trial balance) while the stores keep
// selling. Run it together with checkout.js to see whether reports slow down checkout. With DB_READ_HOSTS set these
// reports are served by the read replicas (runOnReadReplica in accounting-controller.js).
//
//   k6 run -e ADMIN_TOKEN=... load-tests/balance-sheet.js
import http from 'k6/http';
import { check } from 'k6';
import { API, authHeaders, isoDateDaysAgo, required } from './lib/config.js';

const token = required('ADMIN_TOKEN');
const from = __ENV.FROM || isoDateDaysAgo(365);
const to = __ENV.TO || isoDateDaysAgo(0);

export const options = {
  scenarios: {
    month_end_reports: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.REPORTS_PER_MINUTE || 30),
      timeUnit: '1m',
      duration: __ENV.DURATION || '5m',
      preAllocatedVUs: 5,
      maxVUs: 30
    }
  },
  thresholds: {
    'http_req_duration{name:GET balance-sheet}': ['p(95)<3000'],
    'http_req_duration{name:GET trial-balance}': ['p(95)<3000'],
    http_req_failed: ['rate<0.01']
  }
};

export default function () {
  const type = Math.random() < 0.7 ? 'balance-sheet' : 'trial-balance';
  const response = http.get(`${API}/accounting/reports/${type}?from=${from}&to=${to}`, {
    headers: authHeaders(token),
    tags: { name: `GET ${type}` }
  });
  check(response, { 'report returned': (r) => r.status === 200 });
}
