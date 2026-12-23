import { AppError } from '../utils/errors.js';
import { erpService } from './erp-service.js';
import { inventoryService } from './inventory-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { InventoryApprovalDataRepository } from '../repositories/inventory-approval-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new InventoryApprovalDataRepository();

function mapApproval(value) {
  const row = value.get ? value.get({ plain: true }) : value;
  return {
    id: row.id,
    requestType: row.requestType,
    payload: row.payload,
    branchId: row.branchId,
    status: row.status,
    requestedBy: row.requestedBy,
    requesterName: row.requester?.name ?? null,
    decisionBy: row.decisionBy,
    deciderName: row.decider?.name ?? null,
    decisionAt: row.decisionAt,
    decisionNote: row.decisionNote,
    approvalStep: row.approvalStep ?? 0,
    requiredApprovalSteps: 2,
    firstApprovedBy: row.firstApprovedBy ?? null,
    firstApproverName: row.firstApprover?.name ?? null,
    firstApprovedAt: row.firstApprovedAt ?? null,
    result: row.result,
    createdAt: row.createdAt
  };
}

export function createInventoryApprovalService({
  db,
  inventory = inventoryService,
  erp = erpService,
  approvalModel = InventoryApprovalDataRepository.models.InventoryApproval,
  approvalStepModel = InventoryApprovalDataRepository.models.InventoryApprovalStep,
  userModel = InventoryApprovalDataRepository.models.User,
  userNotificationModel = InventoryApprovalDataRepository.models.UserNotification,
  locationModel = InventoryApprovalDataRepository.models.InventoryLocation,
  stocktakeModel = InventoryApprovalDataRepository.models.InventoryStocktake,
  warehouseModel = InventoryApprovalDataRepository.models.InventoryWarehouse
} = {}) {
  const transactionManager = new TransactionManager(db);
  async function resolveBranchId(requestType, payload, transaction) {
    let locationId = payload.locationId;
    if (requestType === 'writeoff' && !locationId) {
      locationId = (await inventory.resolveDefaultLocation(transaction)).id;
    }
    if (requestType === 'stocktake') {
      const stocktake = await dataRepository.resolveBranchIdInventoryStocktakeFindByPk(stocktakeModel, payload, transaction);
      locationId = stocktake?.locationId;
    }
    if (!locationId) {
      throw new AppError(400, 'APPROVAL_LOCATION_REQUIRED', 'Lokasi gudang permintaan persetujuan tidak ditemukan');
    }
    const location = await dataRepository.resolveBranchIdInventoryLocationFindByPk(locationModel, locationId, transaction);
    if (!location) {
      throw new AppError(404, 'APPROVAL_LOCATION_NOT_FOUND', 'Lokasi gudang permintaan persetujuan tidak ditemukan');
    }
    const warehouse = await dataRepository.resolveBranchIdInventoryWarehouseFindByPk(warehouseModel, location, transaction);
    if (!warehouse?.branchId) {
      throw new AppError(404, 'APPROVAL_BRANCH_NOT_FOUND', 'Cabang lokasi permintaan persetujuan tidak ditemukan');
    }
    return warehouse.branchId;
  }

  async function loadApproval(id, transaction) {
    return dataRepository.loadApprovalInventoryApprovalFindByPk(approvalModel, id, userModel, transaction);
  }

  return {
    async createRequest(requestType, payload, requestedBy, branchIds = null) {
      if (!['adjustment', 'writeoff', 'stocktake'].includes(requestType)) {
        throw new AppError(400, 'INVALID_APPROVAL_TYPE', 'Jenis persetujuan inventory tidak dikenal');
      }
      return transactionManager.run(async (transaction) => {
        const branchId = await resolveBranchId(requestType, payload, transaction);
        if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
        }
        const approval = await dataRepository.createRequestInventoryApprovalCreate(approvalModel, requestType, payload, branchId, requestedBy, transaction);
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async list({ page = 1, limit = 20, status = 'pending', branchIds } = {}) {
      if (Array.isArray(branchIds) && branchIds.length === 0) {
        return { data: [], pagination: { page, limit, total: 0 } };
      }
      const where = status === 'all' ? {} : { status };
      if (Array.isArray(branchIds)) where.branchId = dataRepository.listCondition(branchIds);
      const result = await dataRepository.listInventoryApprovalFindAndCountAll(approvalModel, where, userModel, limit, page);
      return {
        data: result.rows.map(mapApproval),
        pagination: { page, limit, total: result.count }
      };
    },

    async approve(id, actorId, decisionNote = null, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const approval = await dataRepository.approveInventoryApprovalFindByPk(approvalModel, id, transaction);
        if (!approval) throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Permintaan persetujuan tidak ditemukan');
        if (approval.status !== 'pending') {
          throw new AppError(409, 'APPROVAL_ALREADY_DECIDED', 'Permintaan ini sudah diputuskan');
        }
        if (approval.requestedBy === actorId) {
          throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'Pemohon tidak dapat menyetujui permintaannya sendiri');
        }
        if (Array.isArray(branchIds) && !branchIds.includes(approval.branchId)) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang permintaan ini');
        }
        const approvalStep = Number(approval.approvalStep ?? 0);
        if (approvalStep === 0) {
          await dataRepository.approveInventoryApprovalStepCreate(approvalStepModel, approval, actorId, decisionNote, transaction);
          await records.update(approval, { approvalStep: 1, firstApprovedBy: actorId, firstApprovedAt: new Date() }, { transaction });
          return mapApproval(await loadApproval(approval.id, transaction));
        }
        if (approval.firstApprovedBy === actorId) {
          throw new AppError(403, 'DISTINCT_APPROVERS_REQUIRED', 'Tahap kedua harus diputuskan admin lain');
        }
        let result;
        if (approval.requestType === 'adjustment') {
          result = await inventory.adjust(approval.payload, actorId, transaction, branchIds);
        } else if (approval.requestType === 'writeoff') {
          result = await erp.createLoss(approval.payload, actorId, transaction, branchIds);
        } else if (approval.requestType === 'stocktake') {
          result = await inventory.postStocktake(approval.payload.stocktakeId, actorId, transaction, branchIds);
        } else {
          throw new AppError(500, 'INVALID_APPROVAL_TYPE', 'Jenis persetujuan inventory tersimpan tidak dikenal');
        }
        await dataRepository.approveInventoryApprovalStepCreate2(approvalStepModel, approval, actorId, decisionNote, transaction);
        await records.update(approval, {
          status: 'approved',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote,
          result: result?.get ? result.get({ plain: true }) : result
        }, { transaction });
        await dataRepository.approveUserNotificationCreate(userNotificationModel, approval, transaction);
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async reject(id, actorId, decisionNote, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const approval = await dataRepository.rejectInventoryApprovalFindByPk2(approvalModel, id, transaction);
        if (!approval) throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Permintaan persetujuan tidak ditemukan');
        if (approval.status !== 'pending') {
          throw new AppError(409, 'APPROVAL_ALREADY_DECIDED', 'Permintaan ini sudah diputuskan');
        }
        if (approval.requestedBy === actorId) {
          throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'Pemohon tidak dapat menolak permintaannya sendiri');
        }
        if (Array.isArray(branchIds) && !branchIds.includes(approval.branchId)) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang permintaan ini');
        }
        const approvalStep = Number(approval.approvalStep ?? 0);
        if (approvalStep >= 1 && approval.firstApprovedBy === actorId) {
          throw new AppError(403, 'DISTINCT_APPROVERS_REQUIRED', 'Keputusan tahap kedua harus dilakukan admin lain');
        }
        await dataRepository.rejectInventoryApprovalStepCreate3(approvalStepModel, approval, approvalStep, actorId, decisionNote, transaction);
        await records.update(approval, {
          status: 'rejected',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote
        }, { transaction });
        await dataRepository.rejectUserNotificationCreate2(userNotificationModel, approval, transaction);
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    }
  };
}

export const inventoryApprovalService = createInventoryApprovalService();
