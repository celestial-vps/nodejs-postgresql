import { AppError } from '../utils/errors.js';
import { transactions } from '../repositories/transaction-manager.js';
import { UserRoleDataRepository } from '../repositories/user-role-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new UserRoleDataRepository();

function permissionsChanged(before, after) {
  return JSON.stringify([...(before ?? [])].sort()) !== JSON.stringify([...(after ?? [])].sort());
}

async function recordPermissionChange({ role, actor, reason, method, transaction }) {
  await dataRepository.recordPermissionChangeAuditLogCreate(actor, role, method, reason, transaction);
}

export function listRoles() {
  return dataRepository.listRolesUserRoleFindAll();
}

export async function createRole(input, actor) {
  return transactions.run(async (transaction) => {
    const role = await dataRepository.createRoleUserRoleCreate(input, transaction);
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
  return transactions.run(async (transaction) => {
    const role = await dataRepository.updateRoleUserRoleFindByPk(id, transaction);
    if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found');
    const changePermissions = input.permissions !== undefined && permissionsChanged(role.permissions, input.permissions);
    if (changePermissions && (input.changeReason?.trim().length ?? 0) < 5) {
      throw new AppError(400, 'ROLE_PERMISSION_REASON_REQUIRED', 'Alasan perubahan izin wajib diisi minimal 5 karakter');
    }
    const { changeReason, ...values } = input;
    if (!Object.keys(values).length) throw new AppError(400, 'ROLE_UPDATE_EMPTY', 'Tidak ada perubahan role yang diberikan');
    await records.update(role, values, { transaction });
    if (changePermissions) {
      await recordPermissionChange({ role, actor, reason: changeReason, method: 'PATCH', transaction });
    }
    return role;
  });
}
