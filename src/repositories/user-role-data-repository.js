import { AuditLog, UserRole } from '../config/models.js';
import { userRoleCreateMapper } from '../mappers/user-role-mapper.js';
/**
 * Sequelize model code of user-role-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class UserRoleDataRepository {
  recordPermissionChangeAuditLogCreate(actor, role, method, reason, transaction) {
    return AuditLog.create({
    userId: actor.id,
    actorRole: actor.role,
    action: 'user_role.permissions_changed',
    resourceType: 'role',
    resourceId: String(role.id),
    method,
    path: method === 'POST' ? '/api/v1/user-roles' : `/api/v1/user-roles/${role.id}`,
    statusCode: method === 'POST' ? 201 : 200,
    outcome: 'success',
    changedFields: ['permissions'],
    changeReason: reason.trim()
  }, { transaction });
  }
  listRolesUserRoleFindAll() {
    return UserRole.findAll({ order: [['code', 'ASC']] });
  }
  createRoleUserRoleCreate(input, transaction) {
    return UserRole.create(userRoleCreateMapper(input), { transaction });
  }
  updateRoleUserRoleFindByPk(id, transaction) {
    return UserRole.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
}
