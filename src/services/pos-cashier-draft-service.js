import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createPosCashierDraftService({ db = sequelize } = {}) {
  return {
    async list(userId, branchIds) {
      return db.query(`SELECT d.id, d.name, d.warehouse_id AS "warehouseId", d.draft,
          d.user_id AS "createdBy", u.name AS "createdByName",
          d.created_at AS "createdAt", d.expires_at AS "expiresAt"
        FROM pos_cashier_drafts d
        JOIN users u ON u.id = d.user_id
        JOIN inventory_warehouses w ON w.id = d.warehouse_id
        WHERE d.expires_at > NOW()
          AND (d.user_id = :userId OR :allBranches OR w.branch_id = ANY(CAST(:branchIds AS uuid[])))
        ORDER BY d.created_at DESC`, {
        replacements: { userId, allBranches: branchIds === null, branchIds: branchIds ?? [] },
        type: QueryTypes.SELECT
      });
    },
    async save(userId, input) {
      const draft = { ...input };
      delete draft.id;
      delete draft.name;
      delete draft.warehouseId;
      draft.items = draft.items.map((item) => {
        const { costPrice: _costPrice, ...safeProduct } = item.product;
        return { ...item, product: safeProduct };
      });
      const [row] = await db.query(`INSERT INTO pos_cashier_drafts
          (id, user_id, name, warehouse_id, draft, expires_at)
        VALUES (:id, :userId, :name, :warehouseId, CAST(:draft AS jsonb), NOW() + INTERVAL '24 hours')
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, warehouse_id = EXCLUDED.warehouse_id,
          draft = EXCLUDED.draft, expires_at = NOW() + INTERVAL '24 hours', updated_at = NOW()
        WHERE pos_cashier_drafts.user_id = EXCLUDED.user_id
        RETURNING id, name, warehouse_id AS "warehouseId", draft,
          created_at AS "createdAt", expires_at AS "expiresAt"`, {
        replacements: {
          id: input.id ?? randomUUID(), userId, name: input.name,
          warehouseId: input.warehouseId, draft: JSON.stringify(draft)
        }, type: QueryTypes.SELECT
      });
      if (!row) throw new AppError(404, 'CASHIER_DRAFT_NOT_FOUND', 'Draft kasir tidak ditemukan');
      return row;
    },
    async remove(userId, id, branchIds) {
      const deleted = await db.query(`DELETE FROM pos_cashier_drafts d USING inventory_warehouses w
        WHERE w.id = d.warehouse_id AND d.id = :id
          AND (d.user_id = :userId OR :allBranches OR w.branch_id = ANY(CAST(:branchIds AS uuid[])))
        RETURNING d.id`, {
        replacements: { userId, id, allBranches: branchIds === null, branchIds: branchIds ?? [] },
        type: QueryTypes.SELECT
      });
      if (!deleted.length) throw new AppError(404, 'CASHIER_DRAFT_NOT_FOUND', 'Draft kasir tidak ditemukan');
    }
  };
}

export const posCashierDraftService = createPosCashierDraftService();
