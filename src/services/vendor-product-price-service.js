import { VendorProductPriceRepository } from '../repositories/vendor-product-price-repository.js';
import { AppError } from '../utils/errors.js';
export function createVendorProductPriceService(repository = new VendorProductPriceRepository()) {
  return {
    async list(vendorId) {
      const vendor = await repository.findVendor(vendorId);
      if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Vendor tidak ditemukan');
      return repository.listForVendor(vendor.id);
    },
    /** Only active vendors and products can get a price. */
    async upsert(vendorId, { productId, unitCost }) {
      const [vendor, product] = await Promise.all([repository.findVendor(vendorId), repository.findProduct(productId)]);
      if (!vendor?.active || !product?.active) throw new AppError(404, 'VENDOR_OR_PRODUCT_NOT_FOUND', 'Vendor atau produk tidak ditemukan atau nonaktif');
      return repository.upsert({ vendorId, productId, unitCost });
    }
  };
}
export const vendorProductPriceService = createVendorProductPriceService();
