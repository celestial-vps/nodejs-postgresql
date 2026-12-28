# Load tests (k6)

k6 is not an npm dependency. Install it separately: `winget install k6 --source winget` (Windows),
`brew install k6` (macOS) or see https://grafana.com/docs/k6/latest/set-up/install-k6/.

The scripts refuse a non-local `BASE_URL` unless `ALLOW_REMOTE_TARGET=true`. Use that only for a staging
environment you own, never production: checkout creates real sales and moves stock.

| Script | Peak it models | Main thresholds |
|---|---|---|
| `checkout.js` | Cashiers at peak, `POST /sales` with `Idempotency-Key`; 5% of requests are re-sent with the same key | p95 < 800 ms, errors < 1%, `checkout_duplicate_sales == 0` |
| `attendance-peak.js` | Every employee clocks in within a 5-minute window at shift start | p95 < 500 ms, > 99% recorded |
| `balance-sheet.js` | Month-end balance sheet and trial balance requests | p95 < 3 s, errors < 1% |

## Preparing data

- **Tokens.** Login is rate limited (10/min), so the scripts take access tokens instead of logging in. Access tokens
  live `JWT_ACCESS_TTL` (15 min by default). For longer runs raise it in the test environment's `.env`.
  - `CASHIER_TOKEN`: a cashier or admin with access to `WAREHOUSE_ID`.
  - `ADMIN_TOKEN`: an admin (accounting reports).
  - `EMPLOYEE_TOKENS_FILE`: JSON array of tokens, one per employee user that has an HR employee record. One VU per token.
- **Stock.** `PRODUCT_IDS` must have enough stock in `WAREHOUSE_ID` for `PEAK_RPS × duration` sales, otherwise the
  run measures `INSUFFICIENT_STOCK` errors. `npm run db:seed-product-stock` (blocked in production) can top it up.
- **Attendance.** Check-in works once per employee per day; a second run the same day gets 409 (counted in
  `attendance_already_checked_in`, not as a failure). Use a fresh database or the next day for clean numbers.

- **Rate limit.** `/api/v1` allows 120 requests per minute per client IP (`src/app.js`). From one machine every
  VU shares one IP, so a peak test mostly measures 429s. Spread the VUs over loopback addresses with
  `--local-ips=127.0.0.10-127.0.0.29` (each address gets its own 120/min), as the commands below do.

## Running

```sh
k6 run --local-ips=127.0.0.10-127.0.0.29 -e CASHIER_TOKEN=$TOKEN -e WAREHOUSE_ID=<uuid> -e PRODUCT_IDS=<uuid>,<uuid> -e PEAK_RPS=20 load-tests/checkout.js
k6 run --local-ips=127.0.0.40-127.0.0.59 -e EMPLOYEE_TOKENS_FILE=./employee-tokens.json -e WINDOW=5m load-tests/attendance-peak.js
k6 run --local-ips=127.0.0.30-127.0.0.34 -e ADMIN_TOKEN=$TOKEN -e REPORTS_PER_MINUTE=30 load-tests/balance-sheet.js
```

Run `checkout.js` and `balance-sheet.js` at the same time to check that month-end reports do not slow down
checkout. While a test runs, watch `/metrics` (`http_request_duration_seconds`, `db_pool_connections`, `outbox_events`) and Kafka consumer lag for `retail-pos-accounting`.

Concurrency correctness (last unit of stock sold exactly once) is covered by
`integration-tests/stock-race-condition.integration.js`, which runs in CI without k6.
