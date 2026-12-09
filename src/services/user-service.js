import bcrypt from 'bcryptjs';
import { sequelize } from '../config/database.js';
import { UserRepository } from '../repositories/user-repository.js';
import { UserRoleRepository } from '../repositories/user-role-repository.js';
import { Customer } from '../config/models.js';
import { config } from '../config/env.js';
import { userCreateMapper, userDto } from '../mappers/user-mapper.js';
import { AppError } from '../utils/errors.js';
import { defaultBranchAssignment, validateBranchAssignments } from './branch-service.js';

const users = new UserRepository();
const roles = new UserRoleRepository();

export async function createUser(input) {
  if (await users.findByEmail(input.email)) {
    throw new AppError(409, 'EMAIL_IN_USE', 'Email is already registered');
  }
  const role = input.role
    ? await roles.findActiveByCode(input.role)
    : await roles.findById(config.DEFAULT_ROLE_ID);
  if (!role || !role.active) throw new AppError(400, 'INVALID_ROLE', 'Role is not active');
  const passwordHash = await bcrypt.hash(input.password, 12);
  return sequelize.transaction(async (transaction) => {
    const branchIds = input.branchIds ?? await defaultBranchAssignment(transaction);
    const branches = await validateBranchAssignments(branchIds, transaction);
    const user = await users.create(userCreateMapper(input, passwordHash, role), { transaction });
    await user.setBranches(branches, { transaction });
    return users.findById(user.id, { transaction });
  });
}

export async function registerCustomer(input) {
  if (await users.findByEmail(input.email)) {
    throw new AppError(409, 'EMAIL_IN_USE', 'Email is already registered');
  }
  const role = await roles.findActiveByCode('customer');
  if (!role) {
    throw new AppError(503, 'CUSTOMER_ROLE_UNAVAILABLE', 'Customer account registration is unavailable');
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  return sequelize.transaction(async (transaction) => {
    const branchIds = await defaultBranchAssignment(transaction);
    const branches = await validateBranchAssignments(branchIds, transaction);
    const user = await users.create(userCreateMapper({
      ...input,
      role: role.code,
      active: true
    }, passwordHash, role), { transaction });
    await user.setBranches(branches, { transaction });
    await Customer.create({
      userId: user.id,
      name: input.name,
      email: input.email,
      phone: input.phone ?? null,
      address: input.address ?? null,
      salesmanId: null,
      active: true
    }, { transaction });
    return users.findById(user.id, { transaction });
  });
}

export async function listUsers(role) {
  const rows = await users.list(role ? { role } : {});
  return rows.map((user) => userDto(user));
}

export async function listUserPage(query) {
  const result = await users.findPage(query);
  return {
    ...result,
    data: result.data.map((user) => userDto(user))
  };
}

export async function updateUser(id, input) {
  const user = await users.findById(id);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  if (input.email && input.email !== user.email && await users.findByEmail(input.email)) {
    throw new AppError(409, 'EMAIL_IN_USE', 'Email is already registered');
  }
  const values = { ...input };
  if (input.role) {
    const role = await roles.findActiveByCode(input.role);
    if (!role) throw new AppError(400, 'INVALID_ROLE', 'Role is not active');
    values.role = role.code;
    values.roleId = role.id;
  }
  return sequelize.transaction(async (transaction) => {
    const current = await users.findById(id, { transaction });
    if (!current) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    await current.update(values, { transaction });
    if (input.branchIds !== undefined) {
      const branches = await validateBranchAssignments(input.branchIds, transaction);
      await current.setBranches(branches, { transaction });
    }
    return users.findById(id, { transaction });
  });
}

export async function deactivateUser(id) {
  return updateUser(id, { active: false });
}

export async function createSalesman(input) {
  return createUser({ ...input, role: 'salesman' });
}

export function listSalesmen() {
  return listUsers('salesman');
}

async function requireSalesman(id) {
  const user = await users.findById(id);
  if (!user || user.role !== 'salesman') {
    throw new AppError(404, 'SALESMAN_NOT_FOUND', 'Salesman not found');
  }
}

export async function updateSalesman(id, input) {
  await requireSalesman(id);
  return updateUser(id, input);
}

export async function deactivateSalesman(id) {
  return updateSalesman(id, { active: false });
}
