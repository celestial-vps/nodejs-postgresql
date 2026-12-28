// Peak checkout: many cashiers creating cash sales at once, each with an Idempotency-Key. A share of the
// iterations re-send the same request with the same key (the cashier tapping "Bayar" twice or a network retry) and
// must get the same sale back, never a second sale.
//
//   k6 run -e CASHIER_TOKENS_FILE=./cashier-tokens.json -e WAREHOUSE_ID=... -e PRODUCT_IDS=uuid1,uuid2 load-tests/checkout.js
// The API allows 120 requests per minute per user, so a peak needs several cashier tokens (a JSON array; each VU
// uses one). CASHIER_TOKEN (a single token) is still accepted for runs below ~2 requests per second.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { SharedArray } from 'k6/data';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';
import { API, authHeaders, required } from './lib/config.js';

const tokens = new SharedArray('cashier tokens', () => {
  if (!__ENV.CASHIER_TOKENS_FILE) return [required('CASHIER_TOKEN')];
  const list = JSON.parse(open(__ENV.CASHIER_TOKENS_FILE));
  if (!Array.isArray(list) || !list.length) throw new Error('CASHIER_TOKENS_FILE must be a non-empty JSON array');
  return list;
});
const warehouseId = required('WAREHOUSE_ID');
const productIds = required('PRODUCT_IDS').split(',').map((id) => id.trim()).filter(Boolean);
const peakRate = Number(__ENV.PEAK_RPS || 20);
const retryShare = Number(__ENV.RETRY_SHARE || 0.05);

const duplicateSales = new Counter('checkout_duplicate_sales');
const checkoutDuration = new Trend('checkout_duration', true);

export const options = {
  scenarios: {
    checkout_peak: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: Math.max(10, peakRate * 2),
      maxVUs: peakRate * 10,
      stages: [
        { target: peakRate, duration: __ENV.RAMP || '1m' },
        { target: peakRate, duration: __ENV.HOLD || '5m' },
        { target: 0, duration: '30s' }
      ]
    }
  },
  thresholds: {
    // Starting targets; adjust to the agreed SLO. Zero duplicate sales is not negotiable.
    checkout_duration: ['p(95)<800', 'p(99)<2000'],
    http_req_failed: ['rate<0.01'],
    checkout_duplicate_sales: ['count==0']
  }
};

function saleBody() {
  const productId = productIds[Math.floor(Math.random() * productIds.length)];
  return JSON.stringify({
    items: [{ productId, quantity: 1 }],
    warehouseId,
    paymentMethod: 'cash',
    // Large enough for any test product; the API returns the change.
    amountPaid: __ENV.AMOUNT_PAID || '10000000'
  });
}

function postSale(body, key) {
  return http.post(`${API}/sales`, body, {
    headers: authHeaders(tokens[(__VU - 1) % tokens.length], { 'Idempotency-Key': key }),
    tags: { name: 'POST /sales' }
  });
}

export default function () {
  const key = uuidv4();
  const body = saleBody();
  const response = postSale(body, key);
  checkoutDuration.add(response.timings.duration);
  const created = check(response, {
    'sale accepted (200/202)': (r) => r.status === 200 || r.status === 202,
    'sale has id': (r) => Boolean(r.json('data.id'))
  });
  if (!created || Math.random() >= retryShare) return;

  const retry = postSale(body, key);
  // Only an accepted retry can be a duplicate; a rejected one (429, 5xx) shows up in http_req_failed instead.
  if (retry.status !== 200 && retry.status !== 202) return;
  const sameSale = retry.json('data.id') === response.json('data.id');
  if (!sameSale) duplicateSales.add(1);
  check(retry, { 'idempotent retry returns the same sale': () => sameSale });
}
