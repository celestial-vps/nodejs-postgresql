import { Op, UniqueConstraintError } from 'sequelize';
import { AccountingJournal, CashierShift, Equipment, EquipmentMaintenanceLog, InventoryApproval, InventoryWarehouse, PurchaseOrder, StoreBranchTask, StoreCloseChecklist, StoreIncident, StoreWasteEntry, StoreTemperatureLog, StoreCleanlinessLog, StoreAssetHandover, UserBranchAccess, User } from '../config/models.js';
/**
 * Sequelize model code of store-operations-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class StoreOperationsDataRepository {
  static operationModels = {
  AccountingJournal,
  CashierShift,
  Equipment,
  EquipmentMaintenanceLog,
  InventoryApproval,
  InventoryWarehouse,
  PurchaseOrder,
  StoreBranchTask,
  StoreCloseChecklist,
  StoreIncident,
  StoreWasteEntry,
  StoreTemperatureLog,
  StoreCleanlinessLog,
  StoreAssetHandover,
  UserBranchAccess,
  User
};
  requireWarehouseInventoryWarehouseFindByPk(models, id) {
    return models.InventoryWarehouse.findByPk(id);
  }
  scopedWarehouseIdsInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  checklistMetricsCashierShiftCount(models, warehouseId, cutoff, options) {
    return models.CashierShift.count({
        where: { warehouseId, status: 'open', openedAt: { [Op.lte]: cutoff } },
        ...options
      });
  }
  checklistMetricsCashierShiftCount2(models, warehouseId, periodStart, cutoff, options) {
    return models.CashierShift.count({
        where: {
          warehouseId,
          status: 'closed',
          closedAt: { [Op.gte]: new Date(`${periodStart}T00:00:00.000Z`), [Op.lte]: cutoff },
          cashDifference: { [Op.ne]: '0' }
        },
        ...options
      });
  }
  checklistMetricsInventoryApprovalCount(models, cutoff, branchIds, options) {
    return models.InventoryApproval.count({
        where: { status: 'pending', createdAt: { [Op.lte]: cutoff }, ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}) },
        ...options
      });
  }
  checklistMetricsPurchaseOrderCount(models, warehouseId, periodEnd, options) {
    return models.PurchaseOrder.count({
        where: {
          warehouseId,
          status: { [Op.notIn]: ['received', 'cancelled'] },
          orderDate: { [Op.lte]: periodEnd }
        },
        ...options
      });
  }
  checklistMetricsAccountingJournalFindAll(models, periodStart, periodEnd, options) {
    return models.AccountingJournal.findAll({
        where: {
          entryDate: { [Op.gte]: periodStart, [Op.lte]: periodEnd }
        },
        include: [{ association: 'lines', attributes: ['debit', 'credit'] }],
        ...options
      });
  }
  listPageCondition(query, warehouseIds) {
    return query.warehouseId
      ? { warehouseId: query.warehouseId }
      : warehouseIds ? { warehouseId: { [Op.in]: warehouseIds } } : {};
  }
  listWarehousesInventoryWarehouseFindAll(models, branchIds) {
    return models.InventoryWarehouse.findAll({
        where: { active: true, ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}) },
        order: [['name', 'ASC']]
      });
  }
  listTasksCondition(models) {
    return [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ];
  }
  createTaskStoreBranchTaskCreate(models, input, userId) {
    return models.StoreBranchTask.create({ ...input, createdBy: userId });
  }
  updateTaskStoreBranchTaskFindByPk(models, id) {
    return models.StoreBranchTask.findByPk(id);
  }
  listIncidentsCondition(models) {
    return [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ];
  }
  createIncidentStoreIncidentCreate(models, input, userId) {
    return models.StoreIncident.create({ ...input, reportedBy: userId });
  }
  resolveIncidentStoreIncidentFindByPk(models, id) {
    return models.StoreIncident.findByPk(id);
  }
  listMaintenanceCondition(models) {
    return [
        { model: models.Equipment, as: 'equipment', attributes: ['id', 'name', 'assetTag'] }
      ];
  }
  createMaintenanceEquipmentFindByPk(models, input, transaction) {
    return models.Equipment.findByPk(input.equipmentId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  createMaintenanceEquipmentMaintenanceLogCreate(models, input, userId, transaction) {
    return models.EquipmentMaintenanceLog.create(
          { ...input, createdBy: userId },
          { transaction }
        );
  }
  createWasteStoreWasteEntryCreate(models, input, userId) {
    return models.StoreWasteEntry.create({ ...input, createdBy: userId });
  }
  createTemperatureLogStoreTemperatureLogCreate(models, input, temperature, minimum, maximum, userId) {
    return models.StoreTemperatureLog.create({
        ...input,
        withinRange: temperature >= minimum && temperature <= maximum,
        checkedBy: userId
      });
  }
  createCleanlinessLogStoreCleanlinessLogCreate(models, input, userId) {
    return models.StoreCleanlinessLog.create({ ...input, checkedBy: userId });
  }
  createAssetHandoverStoreAssetHandoverFindOne(models, input, assetLabel) {
    return models.StoreAssetHandover.findOne({
        where: { warehouseId: input.warehouseId, assetType: input.assetType, assetLabel: { [Op.iLike]: assetLabel }, status: 'out' }
      });
  }
  createAssetHandoverUserFindByPk(models, input) {
    return models.User.findByPk(input.handedTo, { attributes: ['id', 'active'] });
  }
  createAssetHandoverUserBranchAccessFindOne(models, recipient, warehouse) {
    return models.UserBranchAccess.findOne({
        where: { userId: recipient.id, branchId: warehouse.branchId }
      });
  }
  createAssetHandoverStoreAssetHandoverCreate(models, input, assetLabel, userId, now) {
    return models.StoreAssetHandover.create({
          ...input,
          assetLabel,
          handedBy: userId,
          receivedAt: now(),
          status: 'out'
        });
  }
  createAssetHandoverCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  returnAssetHandoverStoreAssetHandoverFindByPk(models, id, transaction) {
    return models.StoreAssetHandover.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  getChecklistStoreCloseChecklistFindOne(models, query) {
    return models.StoreCloseChecklist.findOne({
        where: {
          warehouseId: query.warehouseId,
          periodType: query.periodType,
          periodStart: query.periodStart
        }
      });
  }
  saveChecklistStoreCloseChecklistFindOne(models, where) {
    return models.StoreCloseChecklist.findOne({ where });
  }
  saveChecklistStoreCloseChecklistCreate(models, values) {
    return models.StoreCloseChecklist.create(values);
  }
  completeChecklistStoreCloseChecklistFindByPk(models, id) {
    return models.StoreCloseChecklist.findByPk(id);
  }
  assertAccountingPeriodReadyInventoryWarehouseFindAll(models, transaction) {
    return models.InventoryWarehouse.findAll({
        where: { active: true },
        attributes: ['id', 'name'],
        transaction
      });
  }
  assertAccountingPeriodReadyStoreCloseChecklistFindOne(models, warehouse, startDate, endDate, transaction) {
    return models.StoreCloseChecklist.findOne({
          where: {
            warehouseId: warehouse.id,
            periodType: 'month',
            periodStart: startDate,
            periodEnd: endDate,
            status: 'completed'
          },
          transaction
        });
  }
  requireActiveUserUserFindByPk(models, id) {
    return models.User.findByPk(id);
  }
}
