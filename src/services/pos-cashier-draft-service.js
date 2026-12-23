import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PosCashierDraftRepository } from '../repositories/pos-cashier-draft-repository.js';
const draftDto = (row) => ({
  id: row.id, name: row.name, warehouseId: row.warehouseId, draft: row.draft, createdAt: row.createdAt, expiresAt: row.expiresAt
});
/** Cost prices never leave the back office, so they are stripped from the stored cart. */
const storableDraft = (input) => {
  const { id: _id, name: _name, warehouseId: _warehouseId, ...draft } = input;
  draft.items = draft.items.map((item) => {
    const { costPrice: _costPrice, ...safeProduct } = item.product;
    return { ...item, product: safeProduct };
  });
  return draft;
};
export function createPosCashierDraftService({ repository = new PosCashierDraftRepository() } = {}) {
  return {
    async list(userId, branchIds) {
      return (await repository.listActive(userId, branchIds)).map((row) => ({ ...draftDto(row), createdBy: row.userId, createdByName: row.author.name }));
    },
    async save(userId, input) {
      const row = await repository.save({
        id: input.id ?? randomUUID(), userId, name: input.name, warehouseId: input.warehouseId, draft: storableDraft(input)
      });
      if (!row) throw new AppError(404, 'CASHIER_DRAFT_NOT_FOUND', 'Draft kasir tidak ditemukan');
      return draftDto(row);
    },
    async remove(userId, id, branchIds) {
      if (!await repository.remove(id, userId, branchIds)) throw new AppError(404, 'CASHIER_DRAFT_NOT_FOUND', 'Draft kasir tidak ditemukan');
    }
  };
}
export const posCashierDraftService = createPosCashierDraftService();
