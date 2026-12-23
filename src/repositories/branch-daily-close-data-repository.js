import { StoreBranch, BranchDailyClosure, AuditLog } from '../config/models.js';
/**
 * Sequelize model code of branch-daily-close-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchDailyCloseDataRepository {
  requireBranchStoreBranchFindByPk(branchId) {
    return StoreBranch.findByPk(branchId, { attributes: ['id', 'code', 'name', 'timezone', 'active'] });
  }
  getBranchDailyCloseBranchDailyClosureFindOne(branch, date) {
    return BranchDailyClosure.findOne({ where: { branchId: branch.id, businessDate: date } });
  }
  closeBranchDailyOperationsStoreBranchFindByPk(branch, transaction) {
    return StoreBranch.findByPk(branch.id, { transaction, lock: transaction.LOCK.UPDATE });
  }
  closeBranchDailyOperationsBranchDailyClosureFindOne(branch, date, transaction) {
    return BranchDailyClosure.findOne({
      where: { branchId: branch.id, businessDate: date },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  closeBranchDailyOperationsBranchDailyClosureCreate(branch, date, checks, closingNote, actor, transaction) {
    return BranchDailyClosure.create({
      branchId: branch.id,
      businessDate: date,
      summary: checks,
      closingNote: closingNote?.trim() || null,
      closedBy: actor.id,
      closedAt: new Date()
    }, { transaction });
  }
  closeBranchDailyOperationsAuditLogCreate(actor, branch, date, closingNote, transaction) {
    return AuditLog.create({
      userId: actor.id,
      actorRole: actor.role,
      action: 'branch.daily_closed',
      resourceType: 'branch_daily_closure',
      resourceId: `${branch.id}:${date}`,
      method: 'POST',
      path: `/api/v1/branches/${branch.id}/daily-close`,
      statusCode: 201,
      outcome: 'success',
      changedFields: ['status', 'summary', 'closingNote'],
      changeReason: closingNote?.trim() || null
    }, { transaction });
  }
}
