import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

async function call(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(`${config.courier.apiBaseUrl || 'https://api.biteship.com'}${path}`, {
    method, signal,
    headers: { accept: 'application/json', authorization: config.courier.apiKey, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    const error = new AppError(response.status >= 500 ? 502 : 400, 'BITESHIP_API_ERROR', payload.error ?? payload.message ?? `Biteship merespons HTTP ${response.status}`);
    error.statusCode = response.status;
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }
  return payload;
}

export function createBiteshipCourierAdapter() {
  return {
    async quote(input) {
      if (!config.courier.originPostalCode) throw new AppError(503, 'COURIER_ORIGIN_NOT_CONFIGURED', 'Isi COURIER_ORIGIN_POSTAL_CODE untuk meminta tarif kurir');
      if (!input.postalCode || !input.items?.length) throw new AppError(400, 'COURIER_QUOTE_INPUT_REQUIRED', 'Kode pos tujuan dan minimal satu barang diperlukan');
      return call('/v1/rates/couriers', {
        method: 'POST', signal: input.signal,
        body: {
          origin_postal_code: Number(config.courier.originPostalCode),
          destination_postal_code: Number(input.postalCode),
          couriers: input.couriers ?? config.courier.companies.join(','),
          items: input.items.map((item) => ({
            name: item.name,
            description: item.description,
            value: Number(item.value ?? 0),
            quantity: Number(item.quantity),
            weight: Math.max(1, Math.ceil(Number(item.weightGrams ?? item.weight ?? 1000))),
            length: Number(item.length ?? 1), width: Number(item.width ?? 1), height: Number(item.height ?? 1)
          }))
        }
      });
    },
    async createShipment(input) {
      if (!input.payload || typeof input.payload !== 'object') throw new AppError(400, 'BITESHIP_SHIPMENT_PAYLOAD_REQUIRED', 'Payload pengiriman Biteship wajib disertakan');
      const payload = {
        ...input.payload,
        origin_contact_name: input.payload.origin_contact_name ?? config.courier.originContactName,
        origin_contact_phone: input.payload.origin_contact_phone ?? config.courier.originContactPhone,
        origin_address: input.payload.origin_address ?? config.courier.originAddress,
        origin_postal_code: input.payload.origin_postal_code ?? (Number(config.courier.originPostalCode) || undefined)
      };
      const required = ['origin_contact_name', 'origin_contact_phone', 'origin_address', 'origin_postal_code', 'destination_contact_name', 'destination_contact_phone', 'destination_address', 'courier_company', 'courier_type', 'delivery_type', 'items'];
      const missing = required.filter((field) => payload[field] === undefined || payload[field] === null || payload[field] === '');
      if (missing.length) throw new AppError(400, 'BITESHIP_SHIPMENT_FIELDS_REQUIRED', `Field pengiriman wajib: ${missing.join(', ')}`);
      const result = await call('/v1/orders', { method: 'POST', body: payload, signal: input.signal });
      return { ...result, shipmentId: result.id, trackingId: result.courier?.tracking_id ?? null, trackingNumber: result.courier?.waybill_id ?? null };
    },
    async trackShipment(input) {
      const id = input.trackingId ?? input.shipmentId;
      if (!id) throw new AppError(400, 'BITESHIP_TRACKING_ID_REQUIRED', 'trackingId atau shipmentId wajib diisi');
      return call(`/v1/trackings/${encodeURIComponent(id)}`, { signal: input.signal });
    },
    async cancelShipment(input) {
      if (!input.shipmentId) throw new AppError(400, 'BITESHIP_SHIPMENT_ID_REQUIRED', 'shipmentId Biteship wajib diisi');
      return call(`/v1/orders/${encodeURIComponent(input.shipmentId)}/cancel`, { method: 'POST', body: {}, signal: input.signal });
    }
  };
}

export const biteshipCourierAdapter = createBiteshipCourierAdapter();
