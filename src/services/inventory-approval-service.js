import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { InventoryApproval, User } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { erpService } from './erp-service.js';
import { inventoryService } from './inventory-service.js';

function mapApproval(value) {
  const row = value.get ? value.get({ plain: true }) : value;
  return {
    id: row.id,
    requestType: row.requestType,
    payload: row.payload,
    status: row.status,
    requestedBy: row.requestedBy,
    requesterName: row.requester?.name ?? null,
    decisionBy: row.decisionBy,
    deciderName: row.decider?.name ?? null,
    decisionAt: row.decisionAt,
    decisionNote: row.decisionNote,
    result: row.result,
    createdAt: row.createdAt
  };
}

export function createInventoryApprovalService({
  db = sequelize,
  inventory = inventoryService,
  erp = erpService,
  approvalModel = InventoryApproval,
  userModel = User
} = {}) {
  async function loadApproval(id, transaction) {
    return approvalModel.findByPk(id, {
      include: [
        { model: userModel, as: 'requester', attributes: ['id', 'name'] },
        { model: userModel, as: 'decider', attributes: ['id', 'name'], required: false }
      ],
      transaction
    });
  }

  return {
    async createRequest(requestType, payload, requestedBy) {
      if (!['adjustment', 'writeoff', 'stocktake'].includes(requestType)) {
        throw new AppError(400, 'INVALID_APPROVAL_TYPE', 'Jenis persetujuan inventory tidak dikenal');
      }
      return db.transaction(async (transaction) => {
        const approval = await approvalModel.create({
          id: randomUUID(),
          requestType,
          payload,
          status: 'pending',
          requestedBy
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async list({ page = 1, limit = 20, status = 'pending' } = {}) {
      const where = status === 'all' ? {} : { status };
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

    async approve(id, actorId, decisionNote = null) {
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
        let result;
        if (approval.requestType === 'adjustment') {
          result = await inventory.adjust(approval.payload, actorId, transaction);
        } else if (approval.requestType === 'writeoff') {
          result = await erp.createLoss(approval.payload, actorId, transaction);
        } else if (approval.requestType === 'stocktake') {
          result = await inventory.postStocktake(approval.payload.stocktakeId, actorId, transaction);
        } else {
          throw new AppError(500, 'INVALID_APPROVAL_TYPE', 'Jenis persetujuan inventory tersimpan tidak dikenal');
        }
        await approval.update({
          status: 'approved',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote,
          result: result?.get ? result.get({ plain: true }) : result
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    },

    async reject(id, actorId, decisionNote) {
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
        await approval.update({
          status: 'rejected',
          decisionBy: actorId,
          decisionAt: new Date(),
          decisionNote
        }, { transaction });
        return mapApproval(await loadApproval(approval.id, transaction));
      });
    }
  };
}

export const inventoryApprovalService = createInventoryApprovalService();
