import { sequelize } from '../config/database.js';
import { AuditLog, UserRole } from '../config/models.js';
import { userRoleCreateMapper } from '../mappers/user-role-mapper.js';
import { AppError } from '../utils/errors.js';

function permissionsChanged(before, after) {
  return JSON.stringify([...(before ?? [])].sort()) !== JSON.stringify([...(after ?? [])].sort());
}

async function recordPermissionChange({ role, actor, reason, method, transaction }) {
  await AuditLog.create({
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

export function listRoles() {
  return UserRole.findAll({ order: [['code', 'ASC']] });
}

export async function createRole(input, actor) {
  return sequelize.transaction(async (transaction) => {
    const role = await UserRole.create(userRoleCreateMapper(input), { transaction });
    if (role.permissions?.length) {
      if ((input.changeReason?.trim().length ?? 0) < 5) {
        throw new AppError(400, 'ROLE_PERMISSION_REASON_REQUIRED', 'Alasan perubahan izin wajib diisi minimal 5 karakter');
      }
      await recordPermissionChange({ role, actor, reason: input.changeReason, method: 'POST', transaction });
    }
    return role;
  });
}

export async function updateRole(id, input, actor) {
  return sequelize.transaction(async (transaction) => {
    const role = await UserRole.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found');
    const changePermissions = input.permissions !== undefined && permissionsChanged(role.permissions, input.permissions);
    if (changePermissions && (input.changeReason?.trim().length ?? 0) < 5) {
      throw new AppError(400, 'ROLE_PERMISSION_REASON_REQUIRED', 'Alasan perubahan izin wajib diisi minimal 5 karakter');
    }
    const { changeReason, ...values } = input;
    if (!Object.keys(values).length) throw new AppError(400, 'ROLE_UPDATE_EMPTY', 'Tidak ada perubahan role yang diberikan');
    await role.update(values, { transaction });
    if (changePermissions) {
      await recordPermissionChange({ role, actor, reason: changeReason, method: 'PATCH', transaction });
    }
    return role;
  });
}
