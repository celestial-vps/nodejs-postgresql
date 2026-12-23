import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { InventoryApproval, InventoryApprovalStep, User, UserNotification, InventoryLocation, InventoryStocktake, InventoryWarehouse } from '../config/models.js';
/**
 * Sequelize model code of inventory-approval-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class InventoryApprovalDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { InventoryApproval, InventoryApprovalStep, User, UserNotification, InventoryLocation, InventoryStocktake, InventoryWarehouse };
  resolveBranchIdInventoryStocktakeFindByPk(stocktakeModel, payload, transaction) {
    return stocktakeModel.findByPk(payload.stocktakeId, {
        attributes: ['locationId'],
        transaction
      });
  }
  resolveBranchIdInventoryLocationFindByPk(locationModel, locationId, transaction) {
    return locationModel.findByPk(locationId, {
      attributes: ['warehouseId'],
      transaction
    });
  }
  resolveBranchIdInventoryWarehouseFindByPk(warehouseModel, location, transaction) {
    return warehouseModel.findByPk(location.warehouseId, {
      attributes: ['branchId'],
      transaction
    });
  }
  loadApprovalInventoryApprovalFindByPk(approvalModel, id, userModel, transaction) {
    return approvalModel.findByPk(id, {
      include: [
        { model: userModel, as: 'requester', attributes: ['id', 'name'] },
        { model: userModel, as: 'decider', attributes: ['id', 'name'], required: false },
        { model: userModel, as: 'firstApprover', attributes: ['id', 'name'], required: false }
      ],
      transaction
    });
  }
  createRequestInventoryApprovalCreate(approvalModel, requestType, payload, branchId, requestedBy, transaction) {
    return approvalModel.create({
          id: randomUUID(),
          requestType,
          payload,
          branchId,
          status: 'pending',
          requestedBy
        }, { transaction });
  }
  listCondition(branchIds) {
    return { [Op.in]: branchIds };
  }
  listInventoryApprovalFindAndCountAll(approvalModel, where, userModel, limit, page) {
    return approvalModel.findAndCountAll({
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
  }
  approveInventoryApprovalFindByPk(approvalModel, id, transaction) {
    return approvalModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  approveInventoryApprovalStepCreate(approvalStepModel, approval, actorId, decisionNote, transaction) {
    return approvalStepModel.create({
            id: randomUUID(), approvalId: approval.id, step: 1, decision: 'approved',
            actorId, note: decisionNote
          }, { transaction });
  }
  approveInventoryApprovalStepCreate2(approvalStepModel, approval, actorId, decisionNote, transaction) {
    return approvalStepModel.create({
          id: randomUUID(), approvalId: approval.id, step: 2, decision: 'approved',
          actorId, note: decisionNote
        }, { transaction });
  }
  approveUserNotificationCreate(userNotificationModel, approval, transaction) {
    return userNotificationModel.create({
          userId: approval.requestedBy,
          category: 'approval',
          title: 'Permintaan inventory disetujui',
          body: `Permintaan ${approval.requestType} telah disetujui.`,
          data: { approvalId: approval.id, requestType: approval.requestType, status: 'approved' }
        }, { transaction });
  }
  rejectInventoryApprovalFindByPk2(approvalModel, id, transaction) {
    return approvalModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  rejectInventoryApprovalStepCreate3(approvalStepModel, approval, approvalStep, actorId, decisionNote, transaction) {
    return approvalStepModel.create({
          id: randomUUID(), approvalId: approval.id, step: Math.min(approvalStep + 1, 2),
          decision: 'rejected', actorId, note: decisionNote
        }, { transaction });
  }
  rejectUserNotificationCreate2(userNotificationModel, approval, transaction) {
    return userNotificationModel.create({
          userId: approval.requestedBy,
          category: 'approval',
          title: 'Permintaan inventory ditolak',
          body: `Permintaan ${approval.requestType} telah ditolak.`,
          data: { approvalId: approval.id, requestType: approval.requestType, status: 'rejected' }
        }, { transaction });
  }
}
