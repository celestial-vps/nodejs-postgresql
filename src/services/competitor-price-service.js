import { CompetitorPriceRepository } from '../repositories/competitor-price-repository.js';
import { AppError } from '../utils/errors.js';
const toCents = (value) => Math.round(Number(value) * 100);
const observationDto = (row) => ({
  id: row.id,
  productId: row.productId,
  sku: row.product.sku,
  productName: row.product.name,
  ourPrice: row.product.salePrice,
  branchId: row.branchId,
  branchName: row.branch?.name ?? null,
  competitorName: row.competitorName,
  competitorPrice: row.competitorPrice,
  observedOn: row.observedOn,
  source: row.source,
  notes: row.notes,
  createdAt: row.createdAt,
  priceDifference: ((toCents(row.product.salePrice) - toCents(row.competitorPrice)) / 100).toFixed(2)
});
const editableFields = ({ productId, branchId, competitorName, competitorPrice, observedOn, source, notes }) =>
  ({ productId, branchId, competitorName, competitorPrice, observedOn, source, notes });
export function createCompetitorPriceService(repository = new CompetitorPriceRepository()) {
  return {
    async list(filter) {
      return (await repository.list(filter)).map(observationDto);
    },
    async create(body, actorId) {
      if (!await repository.isActiveProduct(body.productId)) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk aktif tidak ditemukan');
      const row = await repository.create({ ...editableFields(body), createdBy: actorId });
      return { id: row.id };
    },
    async update(id, body) {
      if (!await repository.isActiveProduct(body.productId) || !await repository.update(id, editableFields(body))) {
        throw new AppError(404, 'OBSERVATION_NOT_FOUND', 'Catatan harga atau produk tidak ditemukan');
      }
      return { id };
    },
    async remove(id) {
      if (!await repository.remove(id)) throw new AppError(404, 'OBSERVATION_NOT_FOUND', 'Catatan harga tidak ditemukan');
      return { deleted: true };
    }
  };
}
export const competitorPriceService = createCompetitorPriceService();
