import { FulfillmentShipment } from '../config/models.js';
/** Carrier (courier provider) links of local fulfillment shipments. */
export class FulfillmentShipmentRepository {
  /** A shipped shipment that is not yet linked to a courier provider. */
  async isLinkable(id) {
    return (await FulfillmentShipment.count({ where: { id, status: 'shipped', carrierProvider: null } })) > 0;
  }
  /** Links the provider shipment; returns false when another request linked it first. */
  async linkProvider(id, { provider, providerShipmentId, providerTrackingId, carrier, trackingNumber }) {
    const [count] = await FulfillmentShipment.update(
      { carrierProvider: provider, providerShipmentId, providerTrackingId, carrier, ...(trackingNumber ? { trackingNumber } : {}) },
      { where: { id, carrierProvider: null } }
    );
    return count > 0;
  }
  cancelByProviderShipment(provider, providerShipmentId) {
    return FulfillmentShipment.update({ status: 'cancelled' }, { where: { carrierProvider: provider, providerShipmentId, status: 'shipped' } });
  }
}
