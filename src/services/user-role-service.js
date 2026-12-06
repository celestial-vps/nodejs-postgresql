import { UserRoleRepository } from '../repositories/user-role-repository.js';
import { userRoleCreateMapper } from '../mappers/user-role-mapper.js';
import { AppError } from '../utils/errors.js';

const roles = new UserRoleRepository();

export function listRoles() {
  return roles.findAll();
}

export async function createRole(input) {
  return roles.create(userRoleCreateMapper(input));
}

export async function updateRole(id, input) {
  const role = await roles.update(id, input);
  if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found');
  return role;
}
