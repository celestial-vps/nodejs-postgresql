import { UserRole, AuditLog } from '../config/models.js';
/**
 * Sequelize model code of navigation-menu-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class NavigationMenuDataRepository {
  replaceRoleMenusUserRoleFindByPk(roleId) {
    return UserRole.findByPk(roleId);
  }
  replaceRoleMenusAuditLogCreate(actor, roleId, transaction) {
    return AuditLog.create({
      userId: actor.id, actorRole: actor.role, action: 'navigation.role_menus_changed',
      resourceType: 'role', resourceId: String(roleId), method: 'PUT',
      path: `/api/v1/navigation/roles/${roleId}`, statusCode: 200, outcome: 'success',
      changedFields: ['menus'], changeReason: 'Perubahan menu role melalui panel admin',
    }, { transaction });
  }
}
