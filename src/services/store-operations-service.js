import { Op } from 'sequelize';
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
  async function requireWarehouse(id) {
    const warehouse = await models.InventoryWarehouse.findByPk(id);
    if (!warehouse || !warehouse.active) {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Cabang atau gudang tidak ditemukan');
    }
    return warehouse;
  }

  async function checklistMetrics({ warehouseId, periodStart, periodEnd, transaction }) {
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
        where: { status: 'pending', createdAt: { [Op.lte]: cutoff } },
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

  async function listPage(model, query, extra = {}, include = []) {
    const where = query.warehouseId ? { warehouseId: query.warehouseId } : {};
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
    async listWarehouses() {
      return models.InventoryWarehouse.findAll({
        where: { active: true },
        order: [['name', 'ASC']]
      });
    },

    listTasks(query) {
      return listPage(models.StoreBranchTask, query, {}, [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ]);
    },

    async createTask(input, userId) {
      await requireWarehouse(input.warehouseId);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return models.StoreBranchTask.create({ ...input, createdBy: userId });
    },

    async updateTask(id, input) {
      const task = await models.StoreBranchTask.findByPk(id);
      if (!task) throw new AppError(404, 'BRANCH_TASK_NOT_FOUND', 'Tugas cabang tidak ditemukan');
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

    listIncidents(query) {
      return listPage(models.StoreIncident, query, {}, [
        { model: models.User, as: 'assignee', attributes: ['id', 'name'] }
      ]);
    },

    async createIncident(input, userId) {
      await requireWarehouse(input.warehouseId);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return models.StoreIncident.create({ ...input, reportedBy: userId });
    },

    async resolveIncident(id, resolutionNote) {
      const incident = await models.StoreIncident.findByPk(id);
      if (!incident) throw new AppError(404, 'STORE_INCIDENT_NOT_FOUND', 'Insiden toko tidak ditemukan');
      if (incident.status === 'resolved') return incident;
      await incident.update({ status: 'resolved', resolutionNote, resolvedAt: now() });
      return incident;
    },

    listMaintenance(query) {
      return listPage(models.EquipmentMaintenanceLog, query, {}, [
        { model: models.Equipment, as: 'equipment', attributes: ['id', 'name', 'assetTag'] }
      ]);
    },

    async createMaintenance(input, userId) {
      await requireWarehouse(input.warehouseId);
      return db.transaction(async (transaction) => {
        const equipment = await models.Equipment.findByPk(input.equipmentId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!equipment || !equipment.active) {
          throw new AppError(404, 'EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan');
        }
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

    listWaste(query) {
      return listPage(models.StoreWasteEntry, query, {});
    },

    async createWaste(input, userId) {
      await requireWarehouse(input.warehouseId);
      return models.StoreWasteEntry.create({ ...input, createdBy: userId });
    },

    async getChecklist(query) {
      await requireWarehouse(query.warehouseId);
      const checklist = await models.StoreCloseChecklist.findOne({
        where: {
          warehouseId: query.warehouseId,
          periodType: query.periodType,
          periodStart: query.periodStart
        }
      });
      const periodEnd = checklist?.periodEnd
        ?? (query.periodType === 'day' ? query.periodStart : monthEnd(query.periodStart));
      return { checklist: plain(checklist), metrics: await checklistMetrics({ ...query, periodEnd }) };
    },

    async saveChecklist(input, userId) {
      await requireWarehouse(input.warehouseId);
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

    async completeChecklist(id, userId) {
      const checklist = await models.StoreCloseChecklist.findByPk(id);
      if (!checklist) throw new AppError(404, 'CHECKLIST_NOT_FOUND', 'Checklist penutupan tidak ditemukan');
      if (checklist.status === 'completed') return checklist;

      const checks = checklist.checks ?? {};
      const metrics = await checklistMetrics(checklist);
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
