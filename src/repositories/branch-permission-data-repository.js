import { User, UserBranchAccess, UserBranchPermission, StoreBranch, AuditLog } from '../config/models.js';
import { Op } from 'sequelize';
/**
 * Sequelize model code of branch-permission-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchPermissionDataRepository {
  listUserBranchPermissionsUserFindByPk(userId) {
    return User.findByPk(userId, { attributes: ['id'] });
  }
  listUserBranchPermissionsCondition(userId) {
    return [
    UserBranchAccess.findAll({ where: { userId }, attributes: ['branchId'] }),
    UserBranchPermission.findAll({
      where: { userId },
      include: [{ model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'] }],
      order: [['branchId', 'ASC']]
    })
  ];
  }
  listUserBranchPermissionsStoreBranchFindAll(assignments) {
    return StoreBranch.findAll({
    where: { id: { [Op.in]: assignments.map((assignment) => assignment.branchId) }, active: true },
    attributes: ['id', 'code', 'name'],
    order: [['name', 'ASC']]
  });
  }
  replaceUserBranchPermissionsUserFindByPk(userId, transaction) {
    return User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  replaceUserBranchPermissionsUserBranchAccessFindAll(userId, transaction) {
    return UserBranchAccess.findAll({
      where: { userId },
      attributes: ['branchId'],
      transaction
    });
  }
  replaceUserBranchPermissionsUserBranchPermissionFindAll(userId, transaction) {
    return UserBranchPermission.findAll({ where: { userId }, transaction });
  }
  replaceUserBranchPermissionsUserBranchPermissionDestroy(userId, transaction) {
    return UserBranchPermission.destroy({ where: { userId }, transaction });
  }
  replaceUserBranchPermissionsUserBranchPermissionBulkCreate(input, userId, actor, transaction) {
    return UserBranchPermission.bulkCreate(input.branches.map(({ branchId, actions }) => ({
      userId,
      branchId,
      actions: [...new Set(actions)],
      updatedBy: actor.id
    })), { transaction });
  }
  replaceUserBranchPermissionsAuditLogCreate(actor, userId, reason, transaction) {
    return AuditLog.create({
      userId: actor.id,
      actorRole: actor.role,
      action: 'user.branch_permissions_changed',
      resourceType: 'user',
      resourceId: String(userId),
      method: 'PUT',
      path: `/api/v1/users/${userId}/branch-permissions`,
      statusCode: 200,
      outcome: 'success',
      changedFields: ['branchPermissions'],
      changeReason: reason
    }, { transaction });
  }
  isBranchActionAllowedUserBranchPermissionFindOne(userId, branchId) {
    return UserBranchPermission.findOne({
    where: { userId, branchId },
    attributes: ['actions']
  });
  }
}
