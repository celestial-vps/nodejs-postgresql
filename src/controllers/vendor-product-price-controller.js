import { randomUUID } from 'node:crypto';
import { VendorProductPrice, Vendor, Product } from '../config/models.js';
import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { AppError } from '../utils/errors.js';

export const list = asyncHandler(async (request, response) => {
  const vendor = await Vendor.findByPk(request.params.id);
  if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Vendor tidak ditemukan');
  const rows = await VendorProductPrice.findAll({ where: { vendorId: vendor.id }, include: [{ model: Product, as: 'product' }], order: [[{ model: Product, as: 'product' }, 'name', 'ASC']] });
  response.json(successResponse(rows));
});

export const upsert = asyncHandler(async (request, response) => {
  const { id: vendorId } = request.params;
  const { productId, unitCost } = request.body;
  const [vendor, product] = await Promise.all([Vendor.findByPk(vendorId), Product.findByPk(productId)]);
  if (!vendor?.active || !product?.active) throw new AppError(404, 'VENDOR_OR_PRODUCT_NOT_FOUND', 'Vendor atau produk tidak ditemukan atau nonaktif');
  const [row] = await VendorProductPrice.findOrCreate({ where: { vendorId, productId }, defaults: { id: randomUUID(), vendorId, productId, unitCost } });
  if (Number(row.unitCost) !== Number(unitCost)) await row.update({ unitCost });
  response.json(successResponse(row));
});
