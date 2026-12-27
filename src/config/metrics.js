import client from 'prom-client';

/**
 * Prometheus metrics. Default Node.js metrics include event loop lag (`nodejs_eventloop_lag_*`), heap, GC and
 * active handles. On top of those: HTTP latency per route, the Sequelize pool, the outbox backlog and Kafka
 * message outcomes. Kafka consumer lag is best taken from the brokers (e.g. kafka-exporter), not from each pod.
 */
export const registry = new client.Registry();
registry.setDefaultLabels({ service: process.env.SERVICE_NAME || 'retail-pos-api' });
client.collectDefaultMetrics({ register: registry, eventLoopMonitoringPrecision: 20 });

export const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency by route template',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry]
});

export const kafkaMessagesTotal = new client.Counter({
  name: 'kafka_messages_total',
  help: 'Kafka messages handled, by topic and outcome (processed, dead-lettered)',
  labelNames: ['topic', 'outcome'],
  registers: [registry]
});

/**
 * Registers gauges read at scrape time. Called once from app setup with the live dependencies, so this module
 * stays free of database imports and can be used by tests.
 *
 * @param {object} sources
 * @param {() => { size: number, available: number, using: number, waiting: number } | null} sources.pool
 * @param {() => Promise<{ pending: number, dead: number }>} sources.outbox
 */
export function registerRuntimeGauges({ pool, outbox }) {
  if (registry.getSingleMetric('db_pool_connections')) return;
  new client.Gauge({
    name: 'db_pool_connections',
    help: 'Sequelize connection pool by state (waiting = requests queued for a connection)',
    labelNames: ['state'],
    registers: [registry],
    collect() {
      const stats = pool();
      if (!stats) return;
      for (const state of ['size', 'available', 'using', 'waiting']) this.set({ state }, Number(stats[state] ?? 0));
    }
  });
  new client.Gauge({
    name: 'outbox_events',
    help: 'Outbox events not yet published (pending) and given up (dead)',
    labelNames: ['state'],
    registers: [registry],
    async collect() {
      try {
        const counts = await outbox();
        this.set({ state: 'pending' }, counts.pending);
        this.set({ state: 'dead' }, counts.dead);
      } catch {
        // A failed count must not fail the whole scrape; the gauge keeps its last value.
      }
    }
  });
}

/** Express middleware: observes latency labelled by route template (not raw path, to bound cardinality). */
export function httpMetricsMiddleware() {
  return (request, response, next) => {
    const end = httpRequestDuration.startTimer();
    response.on('finish', () => {
      const route = request.route?.path ? `${request.baseUrl}${request.route.path}` : 'unmatched';
      end({ method: request.method, route, status_code: String(response.statusCode) });
    });
    next();
  };
}
