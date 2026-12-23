import { AppError } from '../utils/errors.js';
import { StoreShippingDataRepository } from '../repositories/store-shipping-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new StoreShippingDataRepository();

function quoteFor({ postalCode, items, productsById, zones }) {
  const code = String(postalCode ?? '').trim();
  const zone = zones
    .filter((candidate) => candidate.active && code.startsWith(candidate.postalPrefix))
    .sort((left, right) => right.postalPrefix.length - left.postalPrefix.length)[0];
  if (!zone) throw new AppError(409, 'SHIPPING_ZONE_NOT_FOUND', 'Belum ada tarif pengiriman untuk kode pos ini');
  const weightKg = items.reduce((sum, line) => {
    const product = productsById.get(line.productId);
    if (!product?.active) throw new AppError(400, 'INVALID_PRODUCT', 'Produk pengiriman tidak ditemukan atau nonaktif');
    return sum + Number(product.shippingWeightKg ?? 0) * Number(line.quantity);
  }, 0);
  const amount = Math.round((Number(zone.baseFee) + weightKg * Number(zone.perKgFee)) * 100) / 100;
  return {
    zoneId: zone.id,
    zoneName: zone.name,
    postalCode: code,
    totalWeightKg: Number(weightKg.toFixed(3)),
    baseFee: String(zone.baseFee),
    perKgFee: String(zone.perKgFee),
    amount: amount.toFixed(2),
    etaMinDays: zone.etaMinDays,
    etaMaxDays: zone.etaMaxDays
  };
}

export function createStoreShippingService({ productModel = StoreShippingDataRepository.models.Product, zoneModel = StoreShippingDataRepository.models.StoreShippingZone } = {}) {
  return {
    async listZones() {
      return dataRepository.listZonesStoreShippingZoneFindAll(zoneModel);
    },
    async saveZone(input, id = null) {
      if (id) {
        const zone = await dataRepository.saveZoneStoreShippingZoneFindByPk(zoneModel, id);
        if (!zone) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Zona ongkir tidak ditemukan');
        await records.update(zone, input);
        return zone;
      }
      return dataRepository.saveZoneStoreShippingZoneCreate(zoneModel, input);
    },
    async quote({ postalCode, items }, transaction) {
      const productIds = [...new Set(items.map((item) => item.productId))];
      const [zones, products] = await Promise.all([
        dataRepository.quoteStoreShippingZoneFindAll(zoneModel, transaction),
        dataRepository.quoteProductFindAll(productModel, productIds, transaction)
      ]);
      const productsById = new Map(products.map((product) => [product.id, product]));
      return quoteFor({ postalCode, items, productsById, zones });
    },
    quoteForProducts({ postalCode, items, productsById, zones }) {
      return quoteFor({ postalCode, items, productsById, zones });
    }
  };
}

export const storeShippingService = createStoreShippingService();
