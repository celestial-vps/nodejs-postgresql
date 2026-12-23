import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryWarehouse, PosCashierDraft, User } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;
/**
 * A user sees a draft they wrote, or any draft of a warehouse in their branches.
 * `branchIds` null means every branch (an administrator without branch assignments).
 */
const visibleTo = (userId, branchIds) => (branchIds === null
  ? {}
  : { [Op.or]: [{ userId }, { '$warehouse.branch_id$': { [Op.in]: branchIds.length ? branchIds : [null] } }] });
/** Data access for parked cashier carts. */
export class PosCashierDraftRepository {
  async listActive(userId, branchIds) {
    const rows = await PosCashierDraft.findAll({
      where: { expiresAt: { [Op.gt]: new Date() }, ...visibleTo(userId, branchIds) },
      include: [
        { model: User, as: 'author', attributes: ['name'], required: true },
        { model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true }
      ],
      order: [['createdAt', 'DESC']]
    });
    return rows.map(plain);
  }
  /** Creates or replaces the author's draft and restarts its lifetime; returns null when another user owns the id. */
  save({ id, userId, name, warehouseId, draft }) {
    return sequelize.transaction(async (transaction) => {
      const expiresAt = new Date(Date.now() + DRAFT_LIFETIME_MS);
      const existing = await PosCashierDraft.findByPk(id, { lock: transaction.LOCK.UPDATE, transaction });
      if (existing && existing.userId !== userId) return null;
      if (existing) return plain(await existing.update({ name, warehouseId, draft, expiresAt }, { transaction }));
      return plain(await PosCashierDraft.create({ id, userId, name, warehouseId, draft, expiresAt }, { transaction }));
    });
  }
  /** Deletes a visible draft; returns false when there is none. */
  async remove(id, userId, branchIds) {
    const visible = await PosCashierDraft.findOne({
      attributes: ['id'],
      where: { id, ...visibleTo(userId, branchIds) },
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true }]
    });
    if (!visible) return false;
    return (await PosCashierDraft.destroy({ where: { id } })) > 0;
  }
}
