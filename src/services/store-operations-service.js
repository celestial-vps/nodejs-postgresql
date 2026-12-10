import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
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
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

const operationModels = {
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

const plain = (value) => value?.get ? value.get({ plain: true }) : value;
const pageOptions = ({ page = 1, limit = 20 }) => ({
  limit,
  offset: (page - 1) * limit
});
const monthEnd = (date) => {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 0))
    .toISOString().slice(0, 10);
};

function checklistReadiness(checks, notes, metrics) {
  const unchecked = ['cashReviewed', 'stockReviewed', 'purchasesReviewed', 'journalsReviewed']
    .filter((key) => checks[key] !== true);
  const hasExceptionNote = Boolean(notes?.trim());
  const acknowledgedCashVariance = checks.cashReviewed === true && hasExceptionNote;
  const acknowledgedOpenPurchaseOrders = checks.purchasesReviewed === true && hasExceptionNote;
  const blocked = Object.entries(metrics)
    .filter(([key, count]) => count > 0
      && !(key === 'unreconciledShifts' && acknowledgedCashVariance)
      && !(key === 'openPurchaseOrders' && acknowledgedOpenPurchaseOrders))
    .map(([key]) => key);
  if ((metrics.unreconciledShifts > 0 || metrics.openPurchaseOrders > 0) && !hasExceptionNote) {
    blocked.push('exceptionNotes');
  }
  return { unchecked, blocked };
}

export function createStoreOperationsService({ db = sequelize, models = operationModels, now = () => new Date() } = {}) {
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function requireWarehouse(id, branchIds = null) {
    const warehouse = await models.InventoryWarehouse.findByPk(id);
    if (!warehouse || !warehouse.active) {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Cabang atau gudang tidak ditemukan');
    }
    assertBranchAccess(warehouse.branchId, branchIds);
    return warehouse;
  }

  async function scopedWarehouseIds(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const warehouses = await models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
    return warehouses.map(({ id }) => id);
  }

  async function checklistMetrics({ warehouseId, periodStart, periodEnd, transaction, branchIds = null }) {
    const cutoff = new Date(`${periodEnd}T23:59:59.999Z`);
    const options = transaction ? { transaction } : {};
    const [openShifts, unreconciledShifts, pendingApprovals, openPurchaseOrders, journals] = await Promise.all([
      models.CashierShift.count({
        where: { warehouseId, status: 'open', openedAt: { [Op.lte]: cutoff } },
        ...options
      }),
      models.CashierShift.count({
        where: {
          warehouseId,
          status: 'closed',
          closedAt: { [Op.gte]: new Date(`${periodStart}T00:00:00.000Z`), [Op.lte]: cutoff },
          cashDifference: { [Op.ne]: '0' }
        },
        ...options
      }),
      models.InventoryApproval.count({
        where: { status: 'pending', createdAt: { [Op.lte]: cutoff }, ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}) },
        ...options
      }),
      models.PurchaseOrder.count({
        where: {
          warehouseId,
          status: { [Op.notIn]: ['received', 'cancelled'] },
          orderDate: { [Op.lte]: periodEnd }
        },
        ...options
      }),
      models.AccountingJournal.findAll({
        where: {
          entryDate: { [Op.gte]: periodStart, [Op.lte]: periodEnd }
        },
        include: [{ association: 'lines', attributes: ['debit', 'credit'] }],
        ...options
      })
    ]);

    const unbalancedJournals = journals.filter((journal) => {
      const row = plain(journal);
      const debitCents = (row.lines ?? []).reduce((sum, line) => sum + Math.round(Number(line.debit) * 100), 0);
      const creditCents = (row.lines ?? []).reduce((sum, line) => sum + Math.round(Number(line.credit) * 100), 0);
      return debitCents !== creditCents;
    }).length;

    return { openShifts, unreconciledShifts, pendingApprovals, openPurchaseOrders, unbalancedJournals };
  }

  async function listPage(model, query, extra = {}, include = [], branchIds = null) {
    const warehouseIds = await scopedWarehouseIds(branchIds);
    if (query.warehouseId) await requireWarehouse(query.warehouseId, branchIds);
    const where = query.warehouseId
      ? { warehouseId: query.warehouseId }
      : warehouseIds ? { warehouseId: { [Op.in]: warehouseIds } } : {};
    const result = await model.findAndCountAll({
      where: { ...where, ...extra },
      include,
      order: [['createdAt', 'DESC']],
      ...pageOptions(query)
    });
    return {
      data: result.rows.map(plain),
      pagination: { page: query.page, limit: query.limit, total: result.count }
    };
  }

  return {
    async listWarehouses(branchIds = null) {
      return models.InventoryWarehouse.findAll({
        where: { active: true, ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}) },
        order: [['name', 'ASC']]
      });
    },

    listTasks(query, branchIds = null) {
      return listPage(models.StoreBranchTask, query, {}, [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ], branchIds);
    },

    async createTask(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return models.StoreBranchTask.create({ ...input, createdBy: userId });
    },

    async updateTask(id, input, branchIds = null) {
      const task = await models.StoreBranchTask.findByPk(id);
      if (!task) throw new AppError(404, 'BRANCH_TASK_NOT_FOUND', 'Tugas cabang tidak ditemukan');
      await requireWarehouse(task.warehouseId, branchIds);
      if (task.status === 'completed' && input.status !== 'completed') {
        throw new AppError(409, 'BRANCH_TASK_COMPLETED', 'Tugas yang sudah selesai tidak dapat dibuka kembali');
      }
      const changes = {
        status: input.status,
        ...(input.completionNote !== undefined ? { completionNote: input.completionNote } : {}),
        ...(input.evidenceUrl !== undefined ? { evidenceUrl: input.evidenceUrl || null } : {})
      };
      changes.completedAt = input.status === 'completed' ? now() : null;
      await task.update(changes);
      return task;
    },

    listIncidents(query, branchIds = null) {
      return listPage(models.StoreIncident, query, {}, [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ], branchIds);
    },

    async createIncident(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return models.StoreIncident.create({ ...input, reportedBy: userId });
    },

    async resolveIncident(id, resolutionNote, branchIds = null) {
      const incident = await models.StoreIncident.findByPk(id);
      if (!incident) throw new AppError(404, 'STORE_INCIDENT_NOT_FOUND', 'Insiden toko tidak ditemukan');
      await requireWarehouse(incident.warehouseId, branchIds);
      if (incident.status === 'resolved') return incident;
      await incident.update({ status: 'resolved', resolutionNote, resolvedAt: now() });
      return incident;
    },

    listMaintenance(query, branchIds = null) {
      return listPage(models.EquipmentMaintenanceLog, query, {}, [
        { model: models.Equipment, as: 'equipment', attributes: ['id', 'name', 'assetTag'] }
      ], branchIds);
    },

    async createMaintenance(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      return db.transaction(async (transaction) => {
        const equipment = await models.Equipment.findByPk(input.equipmentId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!equipment || !equipment.active) {
          throw new AppError(404, 'EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan');
        }
        assertBranchAccess(equipment.branchId ?? warehouse.branchId, branchIds);
        const record = await models.EquipmentMaintenanceLog.create(
          { ...input, createdBy: userId },
          { transaction }
        );
        await equipment.update({
          lastMaintenanceDate: input.serviceDate,
          nextMaintenanceDate: input.nextServiceDate ?? null,
          status: equipment.status === 'maintenance' ? 'active' : equipment.status
        }, { transaction });
        return record;
      });
    },

    listWaste(query, branchIds = null) {
      return listPage(models.StoreWasteEntry, query, {}, [], branchIds);
    },

    async createWaste(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      return models.StoreWasteEntry.create({ ...input, createdBy: userId });
    },

    listTemperatureLogs(query, branchIds = null) {
      return listPage(models.StoreTemperatureLog, query, {}, [], branchIds);
    },

    async createTemperatureLog(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      const temperature = Number(input.temperatureCelsius);
      const minimum = Number(input.minimumCelsius);
      const maximum = Number(input.maximumCelsius);
      return models.StoreTemperatureLog.create({
        ...input,
        withinRange: temperature >= minimum && temperature <= maximum,
        checkedBy: userId
      });
    },

    listCleanlinessLogs(query, branchIds = null) {
      return listPage(models.StoreCleanlinessLog, query, {}, [], branchIds);
    },

    async createCleanlinessLog(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      return models.StoreCleanlinessLog.create({ ...input, checkedBy: userId });
    },

    listAssetHandovers(query, branchIds = null) {
      return listPage(models.StoreAssetHandover, query, {}, [], branchIds);
    },

    async createAssetHandover(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      const assetLabel = input.assetLabel.trim();
      const existingOpenHandover = await models.StoreAssetHandover.findOne({
        where: { warehouseId: input.warehouseId, assetType: input.assetType, assetLabel: { [Op.iLike]: assetLabel }, status: 'out' }
      });
      if (existingOpenHandover) {
        throw new AppError(409, 'ASSET_ALREADY_HANDED_OVER', 'Aset ini masih tercatat berada pada staf lain');
      }
      const recipient = await models.User.findByPk(input.handedTo, { attributes: ['id', 'active'] });
      if (!recipient?.active) throw new AppError(404, 'ASSET_RECIPIENT_NOT_FOUND', 'Penerima aset tidak ditemukan atau tidak aktif');
      const recipientHasBranchAccess = await models.UserBranchAccess.findOne({
        where: { userId: recipient.id, branchId: warehouse.branchId }
      });
      if (!recipientHasBranchAccess) {
        throw new AppError(400, 'ASSET_RECIPIENT_BRANCH_MISMATCH', 'Penerima harus memiliki akses ke cabang aset tersebut');
      }
      try {
        return await models.StoreAssetHandover.create({
          ...input,
          assetLabel,
          handedBy: userId,
          receivedAt: now(),
          status: 'out'
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new AppError(409, 'ASSET_ALREADY_HANDED_OVER', 'Aset ini masih tercatat berada pada staf lain');
        }
        throw error;
      }
    },

    async returnAssetHandover(id, { returnNote = null } = {}, userId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const handover = await models.StoreAssetHandover.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!handover) throw new AppError(404, 'ASSET_HANDOVER_NOT_FOUND', 'Catatan serah-terima aset tidak ditemukan');
        await requireWarehouse(handover.warehouseId, branchIds);
        if (handover.status !== 'out') throw new AppError(409, 'ASSET_ALREADY_RETURNED', 'Aset ini sudah dicatat kembali');
        await handover.update({ status: 'returned', returnedBy: userId, returnedAt: now(), returnNote }, { transaction });
        return handover;
      });
    },

    async getChecklist(query, branchIds = null) {
      await requireWarehouse(query.warehouseId, branchIds);
      const checklist = await models.StoreCloseChecklist.findOne({
        where: {
          warehouseId: query.warehouseId,
          periodType: query.periodType,
          periodStart: query.periodStart
        }
      });
      const periodEnd = checklist?.periodEnd
        ?? (query.periodType === 'day' ? query.periodStart : monthEnd(query.periodStart));
      return { checklist: plain(checklist), metrics: await checklistMetrics({ ...query, periodEnd, branchIds }) };
    },

    async saveChecklist(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      const where = {
        warehouseId: input.warehouseId,
        periodType: input.periodType,
        periodStart: input.periodStart
      };
      const checklist = await models.StoreCloseChecklist.findOne({ where });
      if (checklist?.status === 'completed') {
        throw new AppError(409, 'CHECKLIST_COMPLETED', 'Checklist yang sudah diselesaikan tidak dapat diubah');
      }
      const values = {
        ...input,
        notes: input.notes || null,
        createdBy: checklist?.createdBy ?? userId
      };
      if (checklist) {
        await checklist.update(values);
        return checklist;
      }
      return models.StoreCloseChecklist.create(values);
    },

    async completeChecklist(id, userId, branchIds = null) {
      const checklist = await models.StoreCloseChecklist.findByPk(id);
      if (!checklist) throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Checklist penutupan tidak ditemukan');
      await requireWarehouse(checklist.warehouseId, branchIds);
      if (checklist.status === 'completed') return checklist;

      const checks = checklist.checks ?? {};
      const warehouse = await requireWarehouse(checklist.warehouseId, branchIds);
      const metrics = await checklistMetrics({ ...checklist.get({ plain: true }), branchIds: [warehouse.branchId] });
      const { unchecked, blocked } = checklistReadiness(checks, checklist.notes, metrics);
      if (unchecked.length || blocked.length) {
        throw new AppError(
          409,
          'CHECKLIST_NOT_READY',
          `Checklist belum dapat diselesaikan. Periksa: ${[...unchecked, ...blocked].join(', ')}`
        );
      }
      await checklist.update({ status: 'completed', completedBy: userId, completedAt: now() });
      return checklist;
    },

    async assertAccountingPeriodReady({ startDate, endDate, transaction }) {
      const warehouses = await models.InventoryWarehouse.findAll({
        where: { active: true },
        attributes: ['id', 'name'],
        transaction
      });
      if (!warehouses.length) return;

      const firstDay = new Date(`${startDate}T00:00:00.000Z`);
      const lastDay = new Date(`${endDate}T00:00:00.000Z`);
      if (firstDay.getUTCDate() !== 1 || startDate.slice(0, 7) !== endDate.slice(0, 7) || endDate !== monthEnd(startDate)) {
        throw new AppError(409, 'MONTHLY_CHECKLIST_REQUIRED', 'Checklist tutup bulan hanya dapat digunakan untuk mengunci satu bulan kalender penuh');
      }

      const missing = [];
      const noLongerReady = [];
      for (const warehouse of warehouses) {
        const checklist = await models.StoreCloseChecklist.findOne({
          where: {
            warehouseId: warehouse.id,
            periodType: 'month',
            periodStart: startDate,
            periodEnd: endDate,
            status: 'completed'
          },
          transaction
        });
        if (!checklist) {
          missing.push(warehouse.name);
          continue;
        }
        const checks = checklist.checks ?? {};
        const metrics = await checklistMetrics({ warehouseId: warehouse.id, periodStart: startDate, periodEnd: endDate, transaction });
        const { unchecked, blocked: blockers } = checklistReadiness(checks, checklist.notes, metrics);
        if (unchecked.length || blockers.length) {
          noLongerReady.push(`${warehouse.name} (${[...unchecked, ...blockers].join(', ')})`);
        }
      }
      if (missing.length) {
        throw new AppError(
          409,
          'STORE_CHECKLIST_REQUIRED',
          `Selesaikan checklist tutup bulan untuk semua cabang sebelum tutup buku: ${missing.join(', ')}`
        );
      }
      if (noLongerReady.length) {
        throw new AppError(
          409,
          'STORE_CHECKLIST_NOT_READY',
          `Rekonsiliasi berubah setelah checklist diselesaikan; periksa kembali: ${noLongerReady.join(', ')}`
        );
      }
    }
  };

  async function requireActiveUser(id) {
    const user = await models.User.findByPk(id);
    if (!user || !user.active) {
      throw new AppError(404, 'ASSIGNEE_NOT_FOUND', 'PIC aktif tidak ditemukan');
    }
    return user;
  }
}

export const storeOperationsService = createStoreOperationsService();
