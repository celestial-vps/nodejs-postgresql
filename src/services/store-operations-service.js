import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { StoreOperationsDataRepository } from '../repositories/store-operations-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new StoreOperationsDataRepository();

const operationModels = StoreOperationsDataRepository.operationModels;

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

export function createStoreOperationsService({ db, models = operationModels, now = () => new Date() } = {}) {
  function assertBranchAccess(branchId, branchIds) {
    if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function requireWarehouse(id, branchIds = null) {
    const warehouse = await dataRepository.requireWarehouseInventoryWarehouseFindByPk(models, id);
    if (!warehouse || !warehouse.active) {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Cabang atau gudang tidak ditemukan');
    }
    assertBranchAccess(warehouse.branchId, branchIds);
    return warehouse;
  }

  async function scopedWarehouseIds(branchIds) {
    if (!Array.isArray(branchIds)) return null;
    const warehouses = await dataRepository.scopedWarehouseIdsInventoryWarehouseFindAll(models, branchIds);
    return warehouses.map(({ id }) => id);
  }

  async function checklistMetrics({ warehouseId, periodStart, periodEnd, transaction, branchIds = null }) {
    const cutoff = new Date(`${periodEnd}T23:59:59.999Z`);
    const options = transaction ? { transaction } : {};
    const [openShifts, unreconciledShifts, pendingApprovals, openPurchaseOrders, journals] = await Promise.all([
      dataRepository.checklistMetricsCashierShiftCount(models, warehouseId, cutoff, options),
      dataRepository.checklistMetricsCashierShiftCount2(models, warehouseId, periodStart, cutoff, options),
      dataRepository.checklistMetricsInventoryApprovalCount(models, cutoff, branchIds, options),
      dataRepository.checklistMetricsPurchaseOrderCount(models, warehouseId, periodEnd, options),
      dataRepository.checklistMetricsAccountingJournalFindAll(models, periodStart, periodEnd, options)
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
    const where = dataRepository.listPageCondition(query, warehouseIds);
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
      return dataRepository.listWarehousesInventoryWarehouseFindAll(models, branchIds);
    },

    listTasks(query, branchIds = null) {
      return listPage(models.StoreBranchTask, query, {}, dataRepository.listTasksCondition(models), branchIds);
    },

    async createTask(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return dataRepository.createTaskStoreBranchTaskCreate(models, input, userId);
    },

    async updateTask(id, input, branchIds = null) {
      const task = await dataRepository.updateTaskStoreBranchTaskFindByPk(models, id);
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
      await records.update(task, changes);
      return task;
    },

    listIncidents(query, branchIds = null) {
      return listPage(models.StoreIncident, query, {}, dataRepository.listIncidentsCondition(models), branchIds);
    },

    async createIncident(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      if (input.assignedTo) await requireActiveUser(input.assignedTo);
      return dataRepository.createIncidentStoreIncidentCreate(models, input, userId);
    },

    async resolveIncident(id, resolutionNote, branchIds = null) {
      const incident = await dataRepository.resolveIncidentStoreIncidentFindByPk(models, id);
      if (!incident) throw new AppError(404, 'STORE_INCIDENT_NOT_FOUND', 'Insiden toko tidak ditemukan');
      await requireWarehouse(incident.warehouseId, branchIds);
      if (incident.status === 'resolved') return incident;
      await records.update(incident, { status: 'resolved', resolutionNote, resolvedAt: now() });
      return incident;
    },

    listMaintenance(query, branchIds = null) {
      return listPage(models.EquipmentMaintenanceLog, query, {}, dataRepository.listMaintenanceCondition(models), branchIds);
    },

    async createMaintenance(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      return new TransactionManager(db).run(async (transaction) => {
        const equipment = await dataRepository.createMaintenanceEquipmentFindByPk(models, input, transaction);
        if (!equipment || !equipment.active) {
          throw new AppError(404, 'EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan');
        }
        assertBranchAccess(equipment.branchId ?? warehouse.branchId, branchIds);
        const record = await dataRepository.createMaintenanceEquipmentMaintenanceLogCreate(models, input, userId, transaction);
        await records.update(equipment, {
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
      return dataRepository.createWasteStoreWasteEntryCreate(models, input, userId);
    },

    listTemperatureLogs(query, branchIds = null) {
      return listPage(models.StoreTemperatureLog, query, {}, [], branchIds);
    },

    async createTemperatureLog(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      const temperature = Number(input.temperatureCelsius);
      const minimum = Number(input.minimumCelsius);
      const maximum = Number(input.maximumCelsius);
      return dataRepository.createTemperatureLogStoreTemperatureLogCreate(models, input, temperature, minimum, maximum, userId);
    },

    listCleanlinessLogs(query, branchIds = null) {
      return listPage(models.StoreCleanlinessLog, query, {}, [], branchIds);
    },

    async createCleanlinessLog(input, userId, branchIds = null) {
      await requireWarehouse(input.warehouseId, branchIds);
      return dataRepository.createCleanlinessLogStoreCleanlinessLogCreate(models, input, userId);
    },

    listAssetHandovers(query, branchIds = null) {
      return listPage(models.StoreAssetHandover, query, {}, [], branchIds);
    },

    async createAssetHandover(input, userId, branchIds = null) {
      const warehouse = await requireWarehouse(input.warehouseId, branchIds);
      const assetLabel = input.assetLabel.trim();
      const existingOpenHandover = await dataRepository.createAssetHandoverStoreAssetHandoverFindOne(models, input, assetLabel);
      if (existingOpenHandover) {
        throw new AppError(409, 'ASSET_ALREADY_HANDED_OVER', 'Aset ini masih tercatat berada pada staf lain');
      }
      const recipient = await dataRepository.createAssetHandoverUserFindByPk(models, input);
      if (!recipient?.active) throw new AppError(404, 'ASSET_RECIPIENT_NOT_FOUND', 'Penerima aset tidak ditemukan atau tidak aktif');
      const recipientHasBranchAccess = await dataRepository.createAssetHandoverUserBranchAccessFindOne(models, recipient, warehouse);
      if (!recipientHasBranchAccess) {
        throw new AppError(400, 'ASSET_RECIPIENT_BRANCH_MISMATCH', 'Penerima harus memiliki akses ke cabang aset tersebut');
      }
      try {
        return await dataRepository.createAssetHandoverStoreAssetHandoverCreate(models, input, assetLabel, userId, now);
      } catch (error) {
        if (dataRepository.createAssetHandoverCondition(error)) {
          throw new AppError(409, 'ASSET_ALREADY_HANDED_OVER', 'Aset ini masih tercatat berada pada staf lain');
        }
        throw error;
      }
    },

    async returnAssetHandover(id, { returnNote = null } = {}, userId, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const handover = await dataRepository.returnAssetHandoverStoreAssetHandoverFindByPk(models, id, transaction);
        if (!handover) throw new AppError(404, 'ASSET_HANDOVER_NOT_FOUND', 'Catatan serah-terima aset tidak ditemukan');
        await requireWarehouse(handover.warehouseId, branchIds);
        if (handover.status !== 'out') throw new AppError(409, 'ASSET_ALREADY_RETURNED', 'Aset ini sudah dicatat kembali');
        await records.update(handover, { status: 'returned', returnedBy: userId, returnedAt: now(), returnNote }, { transaction });
        return handover;
      });
    },

    async getChecklist(query, branchIds = null) {
      await requireWarehouse(query.warehouseId, branchIds);
      const checklist = await dataRepository.getChecklistStoreCloseChecklistFindOne(models, query);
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
      const checklist = await dataRepository.saveChecklistStoreCloseChecklistFindOne(models, where);
      if (checklist?.status === 'completed') {
        throw new AppError(409, 'CHECKLIST_COMPLETED', 'Checklist yang sudah diselesaikan tidak dapat diubah');
      }
      const values = {
        ...input,
        notes: input.notes || null,
        createdBy: checklist?.createdBy ?? userId
      };
      if (checklist) {
        await records.update(checklist, values);
        return checklist;
      }
      return dataRepository.saveChecklistStoreCloseChecklistCreate(models, values);
    },

    async completeChecklist(id, userId, branchIds = null) {
      const checklist = await dataRepository.completeChecklistStoreCloseChecklistFindByPk(models, id);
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
      await records.update(checklist, { status: 'completed', completedBy: userId, completedAt: now() });
      return checklist;
    },

    async assertAccountingPeriodReady({ startDate, endDate, transaction }) {
      const warehouses = await dataRepository.assertAccountingPeriodReadyInventoryWarehouseFindAll(models, transaction);
      if (!warehouses.length) return;

      const firstDay = new Date(`${startDate}T00:00:00.000Z`);
      const lastDay = new Date(`${endDate}T00:00:00.000Z`);
      if (firstDay.getUTCDate() !== 1 || startDate.slice(0, 7) !== endDate.slice(0, 7) || endDate !== monthEnd(startDate)) {
        throw new AppError(409, 'MONTHLY_CHECKLIST_REQUIRED', 'Checklist tutup bulan hanya dapat digunakan untuk mengunci satu bulan kalender penuh');
      }

      const missing = [];
      const noLongerReady = [];
      for (const warehouse of warehouses) {
        const checklist = await dataRepository.assertAccountingPeriodReadyStoreCloseChecklistFindOne(models, warehouse, startDate, endDate, transaction);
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
    const user = await dataRepository.requireActiveUserUserFindByPk(models, id);
    if (!user || !user.active) {
      throw new AppError(404, 'ASSIGNEE_NOT_FOUND', 'PIC aktif tidak ditemukan');
    }
    return user;
  }
}

export const storeOperationsService = createStoreOperationsService();
