import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryWarehouse, PurchaseOrder, SupplierDeliveryAppointment, Vendor } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const nextDay = (date) => {
  const end = new Date(date);
  end.setUTCDate(end.getUTCDate() + 1);
  return end;
};
/** Data access for supplier dock appointments. `branchIds` null means every branch is visible. */
export class SupplierDeliveryAppointmentRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }
  async list({ status, from, to, branchIds }) {
    const startsAt = { ...(from ? { [Op.gte]: new Date(from) } : {}), ...(to ? { [Op.lt]: nextDay(to) } : {}) };
    const rows = await SupplierDeliveryAppointment.findAll({
      where: {
        ...(status === 'all' ? {} : { status }),
        ...(from || to ? { startsAt } : {})
      },
      include: [
        {
          model: PurchaseOrder, as: 'purchaseOrder', attributes: ['id'], required: true,
          include: [{ model: Vendor, as: 'vendor', attributes: ['name'], required: true }]
        },
        {
          model: InventoryWarehouse, as: 'warehouse', attributes: ['id', 'name'], required: true,
          ...(branchIds ? { where: { branchId: { [Op.in]: branchIds } } } : {})
        }
      ],
      order: [['startsAt', 'DESC']],
      limit: 500
    });
    return rows.map(plain);
  }
  findOrderForUpdate(id, transaction) {
    return PurchaseOrder.findByPk(id, {
      attributes: ['id', 'warehouseId', 'status'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: ['branchId'], required: true }],
      lock: { level: transaction.LOCK.UPDATE, of: PurchaseOrder },
      transaction
    }).then(plain);
  }
  /** Serialises bookings of one dock so two overlapping slots cannot be inserted concurrently. */
  async lockDock(warehouseId, dockCode, transaction) {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:lockKey))', { replacements: { lockKey: `${warehouseId}:${dockCode}` }, transaction });
  }
  async hasOverlap({ warehouseId, dockCode, startsAt, endsAt }, transaction) {
    const count = await SupplierDeliveryAppointment.count({
      where: { warehouseId, dockCode, status: { [Op.ne]: 'cancelled' }, startsAt: { [Op.lt]: endsAt }, endsAt: { [Op.gt]: startsAt } },
      transaction
    });
    return count > 0;
  }
  async hasActiveForOrder(purchaseOrderId, transaction) {
    return (await SupplierDeliveryAppointment.count({ where: { purchaseOrderId, status: { [Op.ne]: 'cancelled' } }, transaction })) > 0;
  }
  async create(values, transaction) {
    return plain(await SupplierDeliveryAppointment.create(values, { transaction }));
  }
  findForUpdate(id, transaction) {
    return SupplierDeliveryAppointment.findByPk(id, {
      attributes: ['id', 'status'],
      include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: ['branchId'], required: true }],
      lock: { level: transaction.LOCK.UPDATE, of: SupplierDeliveryAppointment },
      transaction
    }).then(plain);
  }
  async update(id, values, transaction) {
    const [, rows] = await SupplierDeliveryAppointment.update(values, { where: { id }, returning: true, transaction });
    return plain(rows[0]);
  }
}
