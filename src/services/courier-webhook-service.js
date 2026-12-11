import { createHash, randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';

const terminalStatus = (status) => {
  const value = String(status ?? '').toLowerCase();
  if (value === 'delivered') return 'delivered';
  if (['cancelled', 'returned', 'rejected', 'disposed'].includes(value)) return 'cancelled';
  return 'shipped';
};

export const courierWebhookService = {
  async listEvents({ limit = 100, status } = {}) {
    const [rows] = await sequelize.query(`SELECT id,provider,event_key AS "eventKey",provider_shipment_id AS "providerShipmentId",
      provider_tracking_id AS "providerTrackingId",provider_status AS "providerStatus",status,error_message AS "errorMessage",
      received_at AS "receivedAt",processed_at AS "processedAt" FROM courier_webhook_events
      WHERE (:status IS NULL OR status=:status) ORDER BY received_at DESC LIMIT :limit`, {
      replacements: { status: status ?? null, limit: Math.min(Math.max(Number(limit) || 100, 1), 500) }
    });
    return rows;
  },
  async replay(id) {
    const [rows] = await sequelize.query(`SELECT event_key AS "eventKey",payload FROM courier_webhook_events WHERE id=:id AND provider='biteship'`, { replacements: { id } });
    if (!rows.length) return null;
    return this.receiveBiteship({ payload: rows[0].payload, deliveryId: `${rows[0].eventKey}:replay:${Date.now()}` });
  },
  async receiveBiteship({ payload, deliveryId }) {
    if (!payload || typeof payload !== 'object' || !Object.keys(payload).length) return { accepted: true, verification: true };
    const providerOrderId = String(payload.order_id ?? '').slice(0, 180);
    const trackingId = String(payload.courier_tracking_id ?? '').slice(0, 180);
    const eventKey = String(deliveryId || payload.id || createHash('sha256').update(JSON.stringify(payload)).digest('hex')).slice(0, 200);
    const providerStatus = String(payload.status ?? '').slice(0, 80);
    const id = randomUUID();
    return sequelize.transaction(async (transaction) => {
      const [inserted] = await sequelize.query(`INSERT INTO courier_webhook_events
        (id,provider,event_key,provider_shipment_id,provider_tracking_id,provider_status,payload,status)
        VALUES (:id,'biteship',:eventKey,:orderId,:trackingId,:providerStatus,CAST(:payload AS jsonb),'received')
        ON CONFLICT (provider,event_key) DO NOTHING RETURNING id`, {
        replacements: { id, eventKey, orderId: providerOrderId || null, trackingId: trackingId || null, providerStatus, payload: JSON.stringify(payload) }, transaction
      });
      if (!inserted.length) return { accepted: true, duplicate: true };

      const mapped = terminalStatus(providerStatus);
      const [updated] = await sequelize.query(`UPDATE fulfillment_shipments SET
        status=CASE WHEN :mapped IN ('delivered','cancelled') THEN :mapped ELSE status END,
        delivered_at=CASE WHEN :mapped='delivered' THEN COALESCE(delivered_at,now()) ELSE delivered_at END,
        tracking_number=COALESCE(NULLIF(:waybill,''),tracking_number),updated_at=now()
        WHERE carrier_provider='biteship' AND
          ((:orderId IS NOT NULL AND provider_shipment_id=:orderId) OR (:trackingId IS NOT NULL AND provider_tracking_id=:trackingId))
        RETURNING fulfillment_order_id AS "fulfillmentOrderId",status`, {
        replacements: { mapped, waybill: String(payload.courier_waybill_id ?? '').slice(0, 160), orderId: providerOrderId || null, trackingId: trackingId || null }, transaction
      });

      if (updated.length && mapped === 'delivered') {
        const orderIds = [...new Set(updated.map((row) => row.fulfillmentOrderId))];
        for (const fulfillmentOrderId of orderIds) {
          const [[remaining]] = await sequelize.query(`SELECT count(*)::int AS count FROM fulfillment_shipments
            WHERE fulfillment_order_id=:fulfillmentOrderId AND status<>'delivered'`, { replacements: { fulfillmentOrderId }, transaction });
          if (Number(remaining.count) === 0) await sequelize.query(`UPDATE fulfillment_orders SET status='delivered',delivered_at=COALESCE(delivered_at,now()),updated_at=now()
            WHERE id=:fulfillmentOrderId AND status IN ('shipped','partially_shipped')`, { replacements: { fulfillmentOrderId }, transaction });
        }
      }
      const resultStatus = updated.length ? 'processed' : 'unmatched';
      await sequelize.query(`UPDATE courier_webhook_events SET status=:status,processed_at=now() WHERE id=:id`, {
        replacements: { id, status: resultStatus }, transaction
      });
      return { accepted: true, matchedShipments: updated.length, status: resultStatus };
    });
  }
};
