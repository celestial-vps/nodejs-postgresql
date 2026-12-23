import { SupplierDeliveryAppointmentRepository } from '../repositories/supplier-delivery-appointment-repository.js';
import { AppError } from '../utils/errors.js';
const SCHEDULABLE_ORDER_STATUSES = ['ordered', 'partially_received'];
const TRANSITIONS = {
  scheduled: ['arrived', 'cancelled'], arrived: ['unloading', 'cancelled'], unloading: ['completed', 'cancelled'], completed: [], cancelled: []
};
/** null when the user may see every branch (an admin without branch assignments). */
const visibleBranches = (user, branchIds) => (user.role === 'admin' && !branchIds.length ? null : branchIds);
const appointmentDto = (row) => ({
  id: row.id,
  purchaseOrderId: row.purchaseOrderId,
  orderId: row.purchaseOrder.id,
  vendorName: row.purchaseOrder.vendor.name,
  warehouseId: row.warehouse.id,
  warehouseName: row.warehouse.name,
  dockCode: row.dockCode,
  carrierName: row.carrierName,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  status: row.status,
  notes: row.notes,
  createdAt: row.createdAt
});
export function createSupplierDeliveryAppointmentService(repository = new SupplierDeliveryAppointmentRepository()) {
  const assertBranch = (branchIds, branchId, message) => {
    if (branchIds.length && !branchIds.includes(branchId)) throw new AppError(403, 'BRANCH_ACCESS_DENIED', message);
  };
  return {
    async list({ status, from, to }, user, branchIds = []) {
      return (await repository.list({ status, from, to, branchIds: visibleBranches(user, branchIds) })).map(appointmentDto);
    },
    /** Books a dock slot for an ordered PO. A dock holds one non-cancelled slot at a time and a PO one active slot. */
    schedule(body, actorId, branchIds = []) {
      return repository.transaction(async (transaction) => {
        const order = await repository.findOrderForUpdate(body.purchaseOrderId, transaction);
        if (!order || !SCHEDULABLE_ORDER_STATUSES.includes(order.status)) {
          throw new AppError(404, 'PURCHASE_ORDER_NOT_SCHEDULABLE', 'PO tidak ditemukan atau belum berstatus dipesan');
        }
        assertBranch(branchIds, order.warehouse.branchId, 'Cabang PO tidak berada dalam cakupan akses');
        if (await repository.hasActiveForOrder(order.id, transaction)) {
          throw new AppError(409, 'PURCHASE_ORDER_ALREADY_SCHEDULED', 'PO ini sudah memiliki jadwal kedatangan aktif');
        }
        const slot = { warehouseId: order.warehouseId, dockCode: body.dockCode, startsAt: body.startsAt, endsAt: body.endsAt };
        await repository.lockDock(slot.warehouseId, slot.dockCode, transaction);
        if (await repository.hasOverlap(slot, transaction)) {
          throw new AppError(409, 'DELIVERY_SLOT_UNAVAILABLE', 'Dermaga sudah memiliki jadwal yang bertumpang tindih');
        }
        const row = await repository.create({
          ...slot, purchaseOrderId: order.id, carrierName: body.carrierName, notes: body.notes, createdBy: actorId
        }, transaction);
        return { id: row.id, purchaseOrderId: row.purchaseOrderId, startsAt: row.startsAt, endsAt: row.endsAt, status: row.status };
      });
    },
    changeStatus(id, { status, notes }, branchIds = []) {
      return repository.transaction(async (transaction) => {
        const current = await repository.findForUpdate(id, transaction);
        if (!current) throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Jadwal kedatangan tidak ditemukan');
        assertBranch(branchIds, current.warehouse.branchId, 'Jadwal berada di luar cakupan cabang');
        if (!TRANSITIONS[current.status]?.includes(status)) {
          throw new AppError(409, 'APPOINTMENT_INVALID_TRANSITION', `Status ${current.status} tidak dapat diubah menjadi ${status}`);
        }
        const row = await repository.update(id, { status, ...(notes === undefined ? {} : { notes }) }, transaction);
        return { id: row.id, status: row.status, notes: row.notes };
      });
    }
  };
}
export const supplierDeliveryAppointmentService = createSupplierDeliveryAppointmentService();
