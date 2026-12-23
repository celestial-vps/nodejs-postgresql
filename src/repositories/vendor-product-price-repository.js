import { randomUUID } from 'node:crypto';
import { Vendor, VendorProductPrice, Product } from '../config/models.js';
/** Data access for the agreed unit cost of a product at a vendor. */
export class VendorProductPriceRepository {
  findVendor(id) {
    return Vendor.findByPk(id);
  }
  findProduct(id) {
    return Product.findByPk(id);
  }
  /** Prices of a vendor with their product, ordered by product name. */
  listForVendor(vendorId) {
    return VendorProductPrice.findAll({
      where: { vendorId },
      include: [{ model: Product, as: 'product' }],
      order: [[{ model: Product, as: 'product' }, 'name', 'ASC']]
    });
  }
  /** Creates the price or changes its unit cost, and returns the stored row. */
  async upsert({ vendorId, productId, unitCost }) {
    const [row] = await VendorProductPrice.findOrCreate({ where: { vendorId, productId }, defaults: { id: randomUUID(), vendorId, productId, unitCost } });
    if (Number(row.unitCost) !== Number(unitCost)) await row.update({ unitCost });
    return row;
  }
}
