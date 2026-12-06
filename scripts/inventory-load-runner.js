const baseUrl = process.env.LOAD_TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const token = process.env.LOAD_TEST_TOKEN;
const requestCount = Number(process.env.LOAD_TEST_REQUESTS ?? 50);
const concurrency = Number(process.env.LOAD_TEST_CONCURRENCY ?? 5);
const allowedHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

let target;
try {
  target = new URL(baseUrl);
} catch {
  throw new Error('LOAD_TEST_BASE_URL must be a valid local URL.');
}

if (target.protocol !== 'http:' || !allowedHosts.has(target.hostname) ||
    target.pathname !== '/' || target.username || target.password || target.search || target.hash) {
  throw new Error('Load test target must be a plain HTTP URL on localhost.');
}
if (!token) throw new Error('Set LOAD_TEST_TOKEN to a local admin access token.');
if (!Number.isInteger(requestCount) || requestCount < 1 || requestCount > 500) {
  throw new Error('LOAD_TEST_REQUESTS must be an integer from 1 to 500.');
}
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) {
  throw new Error('LOAD_TEST_CONCURRENCY must be an integer from 1 to 10.');
}

const endpoint = `${target.origin}/api/v1/inventory/operations-metrics`;
const durations = [];
const failures = [];
let nextRequest = 0;

async function worker() {
  while (nextRequest < requestCount) {
    const requestNumber = nextRequest++;
    const startedAt = performance.now();
    try {
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) {
        failures.push({ request: requestNumber + 1, status: response.status });
        await response.arrayBuffer();
      } else {
        const body = await response.json();
        if (body?.message !== 'Success' || typeof body?.data?.pendingApprovals !== 'number') {
          failures.push({ request: requestNumber + 1, error: 'Unexpected metrics response shape.' });
        }
      }
      durations[requestNumber] = performance.now() - startedAt;
    } catch (error) {
      failures.push({
        request: requestNumber + 1,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, requestCount) }, worker));
if (failures.length) {
  console.error(JSON.stringify({
    error: 'One or more local inventory metrics requests failed.',
    failures: failures.slice(0, 10),
    failureCount: failures.length
  }, null, 2));
  process.exitCode = 1;
} else {
  durations.sort((left, right) => left - right);
  const percentile = (value) => durations[Math.ceil(value * durations.length) - 1];
  console.log(JSON.stringify({
    endpoint,
    requests: requestCount,
    concurrency: Math.min(concurrency, requestCount),
    latencyMs: {
      min: Number(durations[0].toFixed(2)),
      p50: Number(percentile(0.5).toFixed(2)),
      p95: Number(percentile(0.95).toFixed(2)),
      max: Number(durations[durations.length - 1].toFixed(2))
    }
  }, null, 2));
}
