import { createHash } from 'node:crypto';
import { CourierWebhookRepository } from '../repositories/courier-webhook-repository.js';
const PROVIDER = 'biteship';
const repository = new CourierWebhookRepository();
/** Biteship status mapped to our shipment status; anything else means the parcel is still on its way. */
const terminalStatus = (status) => {
  const value = String(status ?? '').toLowerCase();
  if (value === 'delivered') return 'delivered';
  if (['cancelled', 'returned', 'rejected', 'disposed'].includes(value)) return 'cancelled';
  return 'shipped';
};
const eventDto = (row) => ({
  id: row.id, provider: row.provider, eventKey: row.eventKey, providerShipmentId: row.providerShipmentId,
  providerTrackingId: row.providerTrackingId, providerStatus: row.providerStatus, status: row.status,
  errorMessage: row.errorMessage, receivedAt: row.receivedAt, processedAt: row.processedAt
});
export const courierWebhookService = {
  async listEvents({ limit = 100, status } = {}) {
    return (await repository.listEvents({ status, limit: Math.min(Math.max(Number(limit) || 100, 1), 500) })).map(eventDto);
  },
  async replay(id) {
    const event = await repository.findEvent(id, PROVIDER);
    if (!event) return null;
    return this.receiveBiteship({ payload: event.payload, deliveryId: `${event.eventKey}:replay:${Date.now()}` });
  },
  /** Idempotent per delivery id. An empty payload is Biteship's endpoint verification ping. */
  async receiveBiteship({ payload, deliveryId }) {
    if (!payload || typeof payload !== 'object' || !Object.keys(payload).length) return { accepted: true, verification: true };
    const providerShipmentId = String(payload.order_id ?? '').slice(0, 180) || null;
    const providerTrackingId = String(payload.courier_tracking_id ?? '').slice(0, 180) || null;
    const eventKey = String(deliveryId || payload.id || createHash('sha256').update(JSON.stringify(payload)).digest('hex')).slice(0, 200);
    const providerStatus = String(payload.status ?? '').slice(0, 80);
    return repository.transaction(async (transaction) => {
      const event = await repository.recordEvent({
        provider: PROVIDER, eventKey, providerShipmentId, providerTrackingId, providerStatus, payload, status: 'received'
      }, transaction);
      if (!event) return { accepted: true, duplicate: true };
      const mapped = terminalStatus(providerStatus);
      const updated = await repository.applyShipmentStatus({
        provider: PROVIDER,
        providerShipmentId,
        providerTrackingId,
        status: mapped === 'shipped' ? null : mapped,
        trackingNumber: String(payload.courier_waybill_id ?? '').slice(0, 160)
      }, transaction);
      if (updated.length && mapped === 'delivered') {
        for (const fulfillmentOrderId of new Set(updated.map((row) => row.fulfillmentOrderId))) {
          await repository.closeOrderIfAllDelivered(fulfillmentOrderId, transaction);
        }
      }
      const resultStatus = updated.length ? 'processed' : 'unmatched';
      await repository.finishEvent(event.id, resultStatus, transaction);
      return { accepted: true, matchedShipments: updated.length, status: resultStatus };
    });
  }
};
