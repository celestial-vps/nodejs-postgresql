import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { NotificationOutboxRepository } from '../repositories/notification-outbox-repository.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';
import { PushDeviceRepository } from '../repositories/push-device-repository.js';
import { getFirebaseMessaging } from './push-device-service.js';

const outbox = new NotificationOutboxRepository();
const devices = new PushDeviceRepository();

export async function sendWhatsAppTemplate(notification, {
  settings = config.whatsApp,
  fetchImpl = fetch
} = {}) {
  if (!settings) {
    throw Object.assign(new Error('WhatsApp is not configured'), { code: 'WHATSAPP_NOT_CONFIGURED' });
  }
  const response = await fetchImpl(
    `https://graph.facebook.com/${settings.graphApiVersion}/${settings.phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${settings.accessToken}`,
        'content-type': 'application/json'
      },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: notification.recipient.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: settings.templateName,
          language: { code: settings.languageCode },
          components: [{
            type: 'body',
            parameters: [
              { type: 'text', text: notification.payload.saleId },
              { type: 'text', text: notification.payload.status === 'done' ? 'berhasil' : 'gagal' }
            ]
          }]
        }
      })
    }
  );
  if (!response.ok) {
    throw Object.assign(new Error('Meta WhatsApp API rejected the notification'), {
      code: `META_WHATSAPP_HTTP_${response.status}`
    });
  }
}

function pushContent(payload) {
  const completed = payload.status === 'done';
  return {
    notification: {
      title: completed ? 'Pembayaran berhasil' : 'Pembayaran gagal',
      body: completed
        ? `Transaksi ${payload.saleId} sebesar Rp${payload.total} berhasil.`
        : `Transaksi ${payload.saleId} gagal diproses.`
    },
    data: {
      saleId: String(payload.saleId),
      status: String(payload.status),
      total: String(payload.total)
    }
  };
}

export function createNotificationWorker({
  repository = outbox,
  deviceRepository = devices,
  messaging = getFirebaseMessaging(),
  sendWhatsApp = sendWhatsAppTemplate,
  log = logger,
  intervalMs = config.OUTBOX_POLL_INTERVAL_MS
} = {}) {
  let timer;
  let batchPromise;

  async function sendPush(notification) {
    if (!messaging) {
      throw Object.assign(new Error('Firebase push is not configured'), { code: 'FCM_NOT_CONFIGURED' });
    }
    const activeDevices = await deviceRepository.findActiveByUser(notification.userId);
    if (activeDevices.length === 0) {
      log.warn({ userId: notification.userId, saleId: notification.payload.saleId }, 'push notification has no registered devices');
      return;
    }

    for (let index = 0; index < activeDevices.length; index += 500) {
      const batch = activeDevices.slice(index, index + 500);
      const response = await messaging.sendEachForMulticast({
        tokens: batch.map((device) => device.token),
        ...pushContent(notification.payload)
      });
      const transientFailures = [];
      for (let resultIndex = 0; resultIndex < response.responses.length; resultIndex += 1) {
        const result = response.responses[resultIndex];
        if (result.success) continue;
        const code = result.error?.code;
        if (code === 'messaging/invalid-registration-token' ||
          code === 'messaging/registration-token-not-registered') {
          await deviceRepository.deactivate(batch[resultIndex].id);
        } else {
          transientFailures.push(code ?? 'FCM_DELIVERY_FAILED');
        }
      }
      if (transientFailures.length > 0) {
        throw Object.assign(new Error('Firebase could not deliver to all active devices'), {
          code: transientFailures.slice(0, 5).join(',')
        });
      }
    }
  }

  async function processBatch() {
    const notifications = await repository.claimBatch();
    await Promise.all(notifications.map(async (notification) => {
      try {
        if (notification.channel === 'whatsapp') await sendWhatsApp(notification);
        else if (notification.channel === 'push') await sendPush(notification);
        else throw Object.assign(new Error('Unsupported notification channel'), { code: 'UNKNOWN_CHANNEL' });
        await repository.markSent(notification.id);
      } catch (error) {
        const errorCode = error.code ?? 'NOTIFICATION_DELIVERY_FAILED';
        try {
          await repository.reschedule(notification.id, notification.attempts, errorCode);
        } catch (rescheduleError) {
          log.error({ err: rescheduleError, outboxId: notification.id }, 'notification retry scheduling failed');
        }
        log.error({
          errorCode,
          outboxId: notification.id,
          channel: notification.channel,
          attempt: notification.attempts
        }, 'notification delivery failed');
        void operationsMonitoringService.reportJobFailure(error, `notification-${notification.channel}-delivery`);
      }
    }));
  }

  function runOnce() {
    if (batchPromise) return batchPromise;
    batchPromise = processBatch()
      .catch((error) => {
        log.error({ err: error }, 'notification outbox batch failed');
        void operationsMonitoringService.reportJobFailure(error, 'notification-outbox-batch');
      })
      .finally(() => { batchPromise = undefined; });
    return batchPromise;
  }

  return {
    start() {
      if (timer) return;
      void runOnce();
      timer = setInterval(() => { void runOnce(); }, intervalMs);
      timer.unref?.();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (batchPromise) await batchPromise;
    },
    runOnce
  };
}

export function createConfiguredNotificationWorker() {
  if (!config.whatsApp && !config.firebaseServiceAccount) return null;
  return createNotificationWorker();
}
