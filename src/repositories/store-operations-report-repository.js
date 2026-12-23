import { col, fn, literal, Op } from 'sequelize';
import { Equipment, EquipmentMaintenanceLog, InventoryWarehouse, StoreBranch, StoreWasteEntry } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Warehouse filter for the branch scope; `branchIds` null means every branch. */
const warehouseScope = (branchIds) => (branchIds ? { branchId: { [Op.in]: branchIds } } : {});
/** Read models for store operation reports. Dates are ISO `YYYY-MM-DD` strings. */
export class StoreOperationsReportRepository {
  /** Next services of active, non-disposed equipment due up to `to` (and from `from` when given), soonest first. */
  async listMaintenanceDue({ from, to, branchIds }) {
    const rows = await EquipmentMaintenanceLog.findAll({
      attributes: { include: [[literal('CURRENT_DATE'), 'today']] },
      where: { nextServiceDate: { [Op.ne]: null, ...(from ? { [Op.gte]: from } : {}), [Op.lte]: to } },
      include: [
        {
          model: Equipment, as: 'equipment', attributes: ['name', 'category', 'serialNumber'], required: true,
          where: { active: true, status: { [Op.ne]: 'disposed' } }
        },
        {
          model: InventoryWarehouse, as: 'warehouse', attributes: ['name'], required: true, where: warehouseScope(branchIds),
          include: [{ model: StoreBranch, as: 'branch', attributes: ['name'] }]
        }
      ],
      order: [['nextServiceDate', 'ASC'], [{ model: Equipment, as: 'equipment' }, 'name', 'ASC']],
      limit: 1000
    });
    return rows.map(plain);
  }
  /** Waste totals per month, category and branch for entries dated within [from, to]. */
  summarizeWaste({ from, to, branchIds }) {
    const month = fn('to_char', fn('date_trunc', 'month', col('StoreWasteEntry.occurred_at')), 'YYYY-MM');
    return StoreWasteEntry.findAll({
      attributes: [
        [month, 'month'],
        'category',
        [col('warehouse->branch.name'), 'branchName'],
        [fn('COUNT', col('StoreWasteEntry.id')), 'entryCount'],
        [fn('SUM', col('StoreWasteEntry.quantity')), 'quantity'],
        [fn('SUM', col('StoreWasteEntry.estimated_cost')), 'estimatedCost']
      ],
      where: { occurredAt: { [Op.between]: [from, to] } },
      include: [{
        model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: warehouseScope(branchIds),
        include: [{ model: StoreBranch, as: 'branch', attributes: [] }]
      }],
      group: [month, col('StoreWasteEntry.category'), col('warehouse->branch.name')],
      raw: true
    });
  }
}
