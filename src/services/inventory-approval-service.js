import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  InventoryApproval, InventoryApprovalStep, InventoryLocation, InventoryStocktake, InventoryWarehouse, User, UserNotification
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { erpService } from './erp-service.js';
import { inventoryService } from './inventory-service.js';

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
  db = sequelize,
  inventory = inventoryService,
  erp = erpService,
  approvalModel = InventoryApproval,
  approvalStepModel = InventoryApprovalStep,
  userModel = User,
  userNotificationModel = UserNotification,
  locationModel = InventoryLocation,
  stocktakeModel = InventoryStocktake,
  warehouseModel = InventoryWarehouse
} = {}) {
  async function resolveBranchId(requestType, payload, transaction) {
    let locationId = payload.locationId;
    if (requestType === 'writeoff' && !locationId) {
      locationId = (await inventory.resolveDefaultLocation(transaction)).id;
    }
    if (requestType === 'stocktake') {
      const stocktake = await stocktakeModel.findByPk(payload.stocktakeId, {
        attributes: ['locationId'],
        transaction
      });
      locationId = stocktake?.locationId;
    }
    if (!locationId) {
      throw new AppError(400, 'APPROVAL_LOCATION_REQUIRED', 'Lokasi gudang permintaan persetujuan tidak ditemukan');
    }
    const location = await locationModel.findByPk(locationId, {
      attributes: ['warehouseId'],
      transaction
    });
    if (!location) {
      throw new AppError(404, 'APPROVAL_LOCATION_NOT_FOUND', 'Lokasi gudang permintaan persetujuan tidak ditemukan');
    }
    const warehouse = await warehouseModel.findByPk(location.warehouseId, {
      attributes: ['branchId'],
      transaction
    });
    if (!warehouse?.branchId) {
      throw new AppError(404, 'APPROVAL_BRANCH_NOT_FOUND', 'Cabang lokasi permintaan persetujuan tidak ditemukan');
    }
    return warehouse.branchId;
  }

  async function loadApproval(id, transaction) {
    return approvalModel.findByPk(id, {
      include: [
        { model: userModel, as: 'requester', attributes: ['id', 'name'] },
        { model: userModel, as: 'decider', attributes: ['id', 'name'], required: false },
        { model: userModel, as: 'firstApprover', attributes: ['id', 'name'], required: false }
      ],
      transaction
    });
  }

  return {
    async createRequest(requestType, payload, requestedBy, branchIds = null) {
      if (!['adjustment', 'writeoff', 'stocktake'].includes(requestType)) {
        throw new AppError(400, 'INVALID_APPROVAL_TYPE', 'Jenis persetujuan inventory tidak dikenal');
      }
      return db.transaction(async (transaction) => {
        const branchId = await resolveBranchId(requestType, payload, transaction);
        if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
        }
        const approval = await approvalModel.create({
          id: randomUUID(),
          requestType,
          payload,
          branchId,
          status: 'pending',
          requestedBy
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async list({ page = 1, limit = 20, status = 'pending', branchIds } = {}) {
      if (Array.isArray(branchIds) && branchIds.length === 0) {
        return { data: [], pagination: { page, limit, total: 0 } };
      }
      const where = status === 'all' ? {} : { status };
      if (Array.isArray(branchIds)) where.branchId = { [Op.in]: branchIds };
      const result = await approvalModel.findAndCountAll({
        where,
        include: [
          { model: userModel, as: 'requester', attributes: ['id', 'name'] },
          { model: userModel, as: 'decider', attributes: ['id', 'name'], required: false }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(mapApproval),
        pagination: { page, limit, total: result.count }
      };
    },

    async approve(id, actorId, decisionNote = null, branchIds = null) {
      return db.transaction(async (transaction) => {
        const approval = await approvalModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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
          await approvalStepModel.create({
            id: randomUUID(), approvalId: approval.id, step: 1, decision: 'approved',
            actorId, note: decisionNote
          }, { transaction });
          await approval.update({ approvalStep: 1, firstApprovedBy: actorId, firstApprovedAt: new Date() }, { transaction });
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
        await approvalStepModel.create({
          id: randomUUID(), approvalId: approval.id, step: 2, decision: 'approved',
          actorId, note: decisionNote
        }, { transaction });
        await approval.update({
          status: 'approved',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote,
          result: result?.get ? result.get({ plain: true }) : result
        }, { transaction });
        await userNotificationModel.create({
          userId: approval.requestedBy,
          category: 'approval',
          title: 'Permintaan inventory disetujui',
          body: `Permintaan ${approval.requestType} telah disetujui.`,
          data: { approvalId: approval.id, requestType: approval.requestType, status: 'approved' }
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async reject(id, actorId, decisionNote, branchIds = null) {
      return db.transaction(async (transaction) => {
        const approval = await approvalModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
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
        await approvalStepModel.create({
          id: randomUUID(), approvalId: approval.id, step: Math.min(approvalStep + 1, 2),
          decision: 'rejected', actorId, note: decisionNote
        }, { transaction });
        await approval.update({
          status: 'rejected',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote
        }, { transaction });
        await userNotificationModel.create({
          userId: approval.requestedBy,
          category: 'approval',
          title: 'Permintaan inventory ditolak',
          body: `Permintaan ${approval.requestType} telah ditolak.`,
          data: { approvalId: approval.id, requestType: approval.requestType, status: 'rejected' }
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    }
  };
}

export const inventoryApprovalService = createInventoryApprovalService();
