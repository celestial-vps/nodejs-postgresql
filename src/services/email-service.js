import { createTransport } from 'nodemailer';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { EmailOutboxRepository } from '../repositories/email-outbox-repository.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';

const outbox = new EmailOutboxRepository();

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

export function receiptEmailContent(payload) {
  const completed = payload.paymentStatus !== 'failed';
  const rows = payload.items.map((item) => (
    `<tr><td>${escapeHtml(item.name)} (${escapeHtml(item.sku)})</td>` +
    `<td>${escapeHtml(item.quantity)}</td><td>${escapeHtml(item.lineTotal)}</td></tr>`
  )).join('');
  const textItems = payload.items.map((item) => (
    `${item.name} (${item.sku}) x${item.quantity}: ${item.lineTotal}`
  )).join('\n');

  return {
    subject: completed ? `Struk transaksi ${payload.saleId}` : `Status transaksi ${payload.saleId}: gagal`,
    text: [
      `Status pembayaran ${completed ? 'berhasil' : 'gagal'} untuk transaksi ${payload.saleId}`,
      ...(payload.failureReason ? [`Alasan: ${payload.failureReason}`] : []),
      textItems,
      `Subtotal: ${payload.subtotal}`,
      `Diskon: ${payload.discountAmount}`,
      `Pajak: ${payload.taxAmount}`,
      `Total: ${payload.total}`,
      ...(Number(payload.giftCardAmount ?? 0) > 0 ? [`Gift card: ${payload.giftCardAmount}`] : []),
      ...(Number(payload.storeCreditAmount ?? 0) > 0 ? [`Store credit: ${payload.storeCreditAmount}`] : []),
      `Dibayar: ${payload.amountPaid}`,
      `Kembalian: ${payload.changeDue}`
    ].join('\n'),
    html: `<h1>${completed ? 'Struk transaksi' : 'Pembayaran gagal'}</h1><p>${escapeHtml(payload.saleId)}</p>` +
      (payload.failureReason ? `<p>Alasan: ${escapeHtml(payload.failureReason)}</p>` : '') +
      `<table><thead><tr><th>Produk</th><th>Qty</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>` +
      `<p>Subtotal: ${escapeHtml(payload.subtotal)}</p>` +
      `<p>Diskon: ${escapeHtml(payload.discountAmount)}</p>` +
      `<p>Pajak: ${escapeHtml(payload.taxAmount)}</p>` +
      `<p>Total: ${escapeHtml(payload.total)}</p>` +
      (Number(payload.giftCardAmount ?? 0) > 0 ? `<p>Gift card: ${escapeHtml(payload.giftCardAmount)}</p>` : '') +
      (Number(payload.storeCreditAmount ?? 0) > 0 ? `<p>Store credit: ${escapeHtml(payload.storeCreditAmount)}</p>` : '') +
      `<p>Dibayar: ${escapeHtml(payload.amountPaid)}</p>` +
      `<p>Kembalian: ${escapeHtml(payload.changeDue)}</p>`
  };
}

export function createEmailWorker({
  transport,
  repository = outbox,
  sender,
  log = logger,
  intervalMs = config.OUTBOX_POLL_INTERVAL_MS
}) {
  let timer;
  let batchPromise;

  async function processBatch() {
    const messages = await repository.claimBatch();
    for (const message of messages) {
      try {
        const content = receiptEmailContent(message.payload);
        await transport.sendMail({
          from: sender,
          to: message.recipient,
          ...content
        });
        await repository.markSent(message.id);
      } catch (error) {
        const errorCode = error.code ?? 'SMTP_DELIVERY_FAILED';
        try {
          await repository.reschedule(message.id, message.attempts, errorCode);
        } catch (rescheduleError) {
          log.error({ err: rescheduleError, outboxId: message.id }, 'receipt email retry scheduling failed');
        }
        log.error({ errorCode, outboxId: message.id, attempt: message.attempts }, 'receipt email delivery failed');
        void operationsMonitoringService.reportJobFailure(error, 'email-outbox-delivery');
      }
    }
  }

  function runOnce() {
    if (batchPromise) return batchPromise;
    batchPromise = processBatch()
      .catch((error) => {
        log.error({ err: error }, 'receipt email outbox batch failed');
        void operationsMonitoringService.reportJobFailure(error, 'email-outbox-batch');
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

export function createConfiguredEmailWorker() {
  if (!config.smtp) return null;
  const transport = createTransport({
    ...config.smtp,
    connectionTimeout: 10000,
    socketTimeout: 30000
  });
  return createEmailWorker({
    transport,
    sender: config.SMTP_FROM
  });
}
