import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationsMonitoringService } from '../src/services/operations-monitoring-service.js';

function createService({ alerting, queueCount = 0, fetchImpl, clock } = {}) {
  const sent = [];
  const service = createOperationsMonitoringService({
    alerting,
    database: { async authenticate() {} },
    redisClient: { async ping() { return 'PONG'; } },
    models: {
      OutboxEvent: { async count() { return typeof queueCount === 'function' ? queueCount() : queueCount; } },
      EmailOutbox: { async count() { return 0; } },
      NotificationOutbox: { async count() { return 0; } }
    },
    readErrors: async () => [],
    writeError: async () => {},
    fetchImpl: fetchImpl ?? (async (_url, request) => {
      sent.push(JSON.parse(request.body));
      return { ok: true, status: 200 };
    }),
    clock: clock ?? (() => new Date('2026-12-08T00:00:00.000Z')),
    log: { error() {} }
  });
  return { service, sent };
}

test('operational webhook alerts are explicit and include a bounded event payload', async () => {
  const { service, sent } = createService({
    alerting: { provider: 'webhook', webhookUrl: 'https://alerts.example.test/hook', backlogThreshold: 10 }
  });

  const result = await service.sendAlert({ type: 'job_failure', message: 'Daily report failed' });

  assert.deepEqual(result, { provider: 'webhook', delivered: true });
  assert.equal(sent[0].source, 'retail-pos');
  assert.equal(sent[0].type, 'job_failure');
  assert.equal(sent[0].message, 'Daily report failed');
});

test('operational alert delivery fails explicitly when provider credentials are blank', async () => {
  const { service } = createService({
    alerting: { provider: 'webhook', webhookUrl: '', backlogThreshold: 10 }
  });

  await assert.rejects(service.sendTestAlert(), { code: 'OPERATIONAL_ALERT_WEBHOOK_NOT_CONFIGURED' });
});

test('queue backlog alerts fire only on incident transitions and report recovery', async () => {
  let queueCount = 11;
  const sent = [];
  const { service } = createService({
    alerting: { provider: 'webhook', webhookUrl: 'https://alerts.example.test/hook', backlogThreshold: 10 },
    queueCount: () => queueCount,
    fetchImpl: async (_url, request) => {
      sent.push(JSON.parse(request.body));
      return { ok: true, status: 200 };
    }
  });

  await service.monitorOnce();
  await service.monitorOnce();
  assert.equal(sent.filter((event) => event.type === 'queue_backlog').length, 1);
  queueCount = 0;
  await service.monitorOnce();
  assert.equal(sent.filter((event) => event.type === 'incident_recovered').length, 1);
});
