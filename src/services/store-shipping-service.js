import { Product, StoreShippingZone } from '../config/models.js';
import { AppError } from '../utils/errors.js';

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

export function createStoreShippingService({ productModel = Product, zoneModel = StoreShippingZone } = {}) {
  return {
    async listZones() {
      return zoneModel.findAll({ order: [['postalPrefix', 'ASC'], ['name', 'ASC']] });
    },
    async saveZone(input, id = null) {
      if (id) {
        const zone = await zoneModel.findByPk(id);
        if (!zone) throw new AppError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Zona ongkir tidak ditemukan');
        await zone.update(input);
        return zone;
      }
      return zoneModel.create(input);
    },
    async quote({ postalCode, items }, transaction) {
      const productIds = [...new Set(items.map((item) => item.productId))];
      const [zones, products] = await Promise.all([
        zoneModel.findAll({ where: { active: true }, transaction }),
        productModel.findAll({ where: { id: productIds }, attributes: ['id', 'active', 'shippingWeightKg'], transaction })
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
