import { col, fn, Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { CourierWebhookEvent, FulfillmentOrder, FulfillmentShipment } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const keepOrNow = () => fn('COALESCE', col('delivered_at'), fn('now'));
/** Data access for inbound courier webhooks and the shipments they update. */
export class CourierWebhookRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }
  async listEvents({ status, limit }) {
    const rows = await CourierWebhookEvent.findAll({
      attributes: { exclude: ['payload'] }, where: status ? { status } : {}, order: [['receivedAt', 'DESC']], limit
    });
    return rows.map(plain);
  }
  findEvent(id, provider) {
    return CourierWebhookEvent.findOne({ attributes: ['eventKey', 'payload'], where: { id, provider } }).then(plain);
  }
  /** Stores the event once per (provider, event key); returns null when it was already stored. */
  async recordEvent(values, transaction) {
    const [row, created] = await CourierWebhookEvent.findOrCreate({
      where: { provider: values.provider, eventKey: values.eventKey }, defaults: values, transaction
    });
    return created ? plain(row) : null;
  }
  finishEvent(id, status, transaction) {
    return CourierWebhookEvent.update({ status, processedAt: new Date() }, { where: { id }, transaction });
  }
  /**
   * Applies a provider status to the provider's shipments matching the provider order id or tracking id.
   * `status` null keeps the shipment status; delivered keeps an earlier delivery time. Returns the updated shipments.
   */
  async applyShipmentStatus({ provider, providerShipmentId, providerTrackingId, status, trackingNumber }, transaction) {
    const match = [
      ...(providerShipmentId ? [{ providerShipmentId }] : []),
      ...(providerTrackingId ? [{ providerTrackingId }] : [])
    ];
    if (!match.length) return [];
    const [, rows] = await FulfillmentShipment.update({
      // Rewriting the filtered provider keeps the statement non-empty, so updated_at moves even without other changes.
      carrierProvider: provider,
      ...(status ? { status } : {}),
      ...(status === 'delivered' ? { deliveredAt: keepOrNow() } : {}),
      ...(trackingNumber ? { trackingNumber } : {})
    }, { where: { carrierProvider: provider, [Op.or]: match }, returning: true, transaction });
    return rows.map(plain);
  }
  /** Marks a shipped order delivered once none of its parcels is still undelivered. */
  async closeOrderIfAllDelivered(fulfillmentOrderId, transaction) {
    const remaining = await FulfillmentShipment.count({ where: { fulfillmentOrderId, status: { [Op.ne]: 'delivered' } }, transaction });
    if (remaining > 0) return;
    await FulfillmentOrder.update(
      { status: 'delivered', deliveredAt: keepOrNow() },
      { where: { id: fulfillmentOrderId, status: { [Op.in]: ['shipped', 'partially_shipped'] } }, transaction }
    );
  }
}
