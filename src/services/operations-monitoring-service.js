import { createTransport } from 'nodemailer';
import { config } from '../config/env.js';
import { redis } from '../config/redis.js';
import { logger } from '../config/logger.js';
import { readRecentErrorLogs, writeErrorLog } from '../utils/error-logger.js';
import { OperationsMonitoringDataRepository } from '../repositories/operations-monitoring-data-repository.js';
import { DatabaseHealthRepository } from '../repositories/database-health-repository.js';
const dataRepository = new OperationsMonitoringDataRepository();

const alertCooldownMs = 5 * 60 * 1000;

export function createOperationsMonitoringService({
  alerting = config.operationsAlerting,
  database: databaseHealth = new DatabaseHealthRepository(),
  redisClient = redis,
  models = OperationsMonitoringDataRepository.modelsDefaults,
  readErrors = readRecentErrorLogs,
  writeError = writeErrorLog,
  mailer,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
  log = logger
} = {}) {
  let kafkaConnected = false;
  let pollTimer;
  let monitorPromise;
  let configuredMailer = mailer;
  const lastAlertAt = new Map();
  const activeIncidents = new Set();

  const enabled = alerting.provider !== 'disabled';

  function setKafkaConnected(connected) {
    kafkaConnected = Boolean(connected);
  }

  async function sendAlert(alert) {
    if (!enabled) {
      throw Object.assign(new Error('Operational alert delivery is disabled; configure an alert provider to send alerts.'), {
        code: 'OPERATIONAL_ALERTS_DISABLED',
        status: 503
      });
    }

    const body = {
      source: 'retail-pos',
      type: String(alert.type ?? 'operational'),
      message: String(alert.message ?? '').slice(0, 1000),
      occurredAt: clock().toISOString()
    };
    if (!body.message) throw new Error('Operational alert message is required.');

    if (alerting.provider === 'webhook') {
      if (!alerting.webhookUrl) {
        throw Object.assign(new Error('Webhook alert provider is selected but its URL is blank.'), {
          code: 'OPERATIONAL_ALERT_WEBHOOK_NOT_CONFIGURED',
          status: 503
        });
      }
      if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable for webhook alert delivery.');
      const response = await fetchImpl(alerting.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) {
        throw Object.assign(new Error(`Alert webhook returned HTTP ${response.status}.`), {
          code: 'OPERATIONAL_ALERT_WEBHOOK_FAILED'
        });
      }
      return { provider: 'webhook', delivered: true };
    }

    if (alerting.provider === 'email') {
      if (!alerting.emailTo || !config.smtp) {
        throw Object.assign(new Error('Email alert provider requires OPERATIONS_ALERT_EMAIL_TO and SMTP configuration.'), {
          code: 'OPERATIONAL_ALERT_EMAIL_NOT_CONFIGURED',
          status: 503
        });
      }
      configuredMailer ??= createTransport({
        ...config.smtp,
        connectionTimeout: 10000,
        socketTimeout: 30000
      });
      await configuredMailer.sendMail({
        from: config.SMTP_FROM,
        to: alerting.emailTo,
        subject: `[Retail POS] ${body.type}`,
        text: `${body.message}\nOccurred at: ${body.occurredAt}`
      });
      return { provider: 'email', delivered: true };
    }

    throw Object.assign(new Error(`Unsupported operational alert provider: ${alerting.provider}`), {
      code: 'OPERATIONAL_ALERT_PROVIDER_UNSUPPORTED',
      status: 503
    });
  }

  async function notifyOnce(key, alert) {
    const now = clock().getTime();
    if (now - (lastAlertAt.get(key) ?? 0) < alertCooldownMs) return false;
    lastAlertAt.set(key, now);
    try {
      await sendAlert(alert);
      return true;
    } catch (error) {
      log.error({ err: error, alertType: alert.type }, 'operational alert delivery failed');
      return false;
    }
  }

  async function alertJobFailure(error, job) {
    const safeJob = String(job || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 100);
    const failure = error instanceof Error ? error : new Error(String(error));
    if (enabled) {
      await notifyOnce(`job:${safeJob}:${failure.code ?? failure.name}`, {
        type: 'job_failure',
        message: `Scheduled job "${safeJob}" failed (${failure.code ?? failure.name}).`
      });
    }
  }

  async function reportJobFailure(error, job) {
    const safeJob = String(job || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 100);
    const failure = error instanceof Error ? error : new Error(String(error));
    try {
      await writeError(failure, { method: 'SCHEDULED', path: `/jobs/${safeJob}` });
    } catch (writeFailure) {
      log.error({ err: writeFailure, job: safeJob }, 'failed to persist scheduled job failure');
    }
    await alertJobFailure(failure, safeJob);
  }

  async function countQueues() {
    const [paymentOutbox, emailOutbox, notificationOutbox] = await Promise.all([
      dataRepository.countQueuesOutboxEventCount(models),
      dataRepository.countQueuesEmailOutboxCount(models),
      dataRepository.countQueuesNotificationOutboxCount(models)
    ]);
    return {
      paymentOutbox,
      emailOutbox,
      notificationOutbox,
      total: paymentOutbox + emailOutbox + notificationOutbox
    };
  }

  async function getStatus() {
    const [databaseResult, redisResult, queueBacklog, errorEntries] = await Promise.all([
      databaseHealth.authenticate().then(() => true, () => false),
      redisClient.ping().then(() => true, () => false),
      countQueues(),
      readErrors(100)
    ]);
    const paymentProvider = config.paymentProvider === 'mock'
      ? 'mock'
      : config.paymentProvider === 'xendit'
        ? (config.xenditSecretKey && config.xenditCallbackToken ? 'configured' : 'misconfigured')
        : (config.paymentAdapterModule ? 'configured' : 'misconfigured');
    const integrations = {
      database: { status: databaseResult ? 'healthy' : 'unavailable' },
      redis: { status: redisResult ? 'healthy' : 'unavailable' },
      kafka: { status: kafkaConnected ? 'healthy' : 'unavailable' },
      smtp: { status: config.smtp ? 'configured' : 'disabled' },
      paymentProvider: { status: paymentProvider },
      whatsapp: { status: config.whatsApp ? 'configured' : 'disabled' },
      push: { status: config.firebaseServiceAccount ? 'configured' : 'disabled' }
    };
    return {
      checkedAt: clock().toISOString(),
      integrations,
      queueBacklog: { ...queueBacklog, threshold: alerting.backlogThreshold },
      failedJobs: errorEntries.filter(({ path }) => path.startsWith('/jobs/') || path.startsWith('/monitoring/backups/')),
      alerting: { provider: alerting.provider, enabled }
    };
  }

  async function monitorOnce() {
    if (monitorPromise) return monitorPromise;
    monitorPromise = (async () => {
      const status = await getStatus();
      const currentIncidents = new Set();
      for (const [name, integration] of Object.entries(status.integrations)) {
        if (integration.status === 'unavailable') {
          const key = `integration:${name}`;
          currentIncidents.add(key);
          if (!activeIncidents.has(key)) {
            await notifyOnce(key, {
              type: 'integration_failure',
              message: `Integration "${name}" is unavailable.`
            });
          }
        }
      }
      if (status.queueBacklog.total >= status.queueBacklog.threshold) {
        const key = 'queue:backlog';
        currentIncidents.add(key);
        if (!activeIncidents.has(key)) {
          await notifyOnce(key, {
            type: 'queue_backlog',
            message: `Operational queue backlog is ${status.queueBacklog.total}, threshold is ${status.queueBacklog.threshold}.`
          });
        }
      }
      for (const key of activeIncidents) {
        if (!currentIncidents.has(key)) {
          await notifyOnce(`${key}:recovered`, {
            type: 'incident_recovered',
            message: `Operational incident "${key}" has recovered.`
          });
        }
      }
      activeIncidents.clear();
      for (const key of currentIncidents) activeIncidents.add(key);
      return status;
    })().finally(() => { monitorPromise = undefined; });
    return monitorPromise;
  }

  function start() {
    if (!enabled || pollTimer) return { stop() {} };
    const run = () => {
      void monitorOnce().catch((error) => {
        log.error({ err: error }, 'operational monitoring poll failed');
      });
    };
    run();
    pollTimer = setInterval(run, alerting.pollIntervalMs);
    pollTimer.unref?.();
    return {
      stop() {
        clearInterval(pollTimer);
        pollTimer = undefined;
      }
    };
  }

  return {
    enabled,
    getStatus,
    monitorOnce,
    alertJobFailure,
    reportJobFailure,
    sendAlert,
    sendTestAlert: () => sendAlert({
      type: 'test_alert',
      message: 'Operational alert delivery test.'
    }),
    setKafkaConnected,
    start
  };
}

export const operationsMonitoringService = createOperationsMonitoringService();
