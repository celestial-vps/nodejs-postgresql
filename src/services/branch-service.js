import { BranchRepository } from '../repositories/branch-repository.js';
import { InventoryWarehouse, StoreBranch } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const branches = new BranchRepository();

export function listBranches() {
  return branches.findAll();
}

export async function createBranch(input) {
  const code = input.code.toUpperCase();
  if (await branches.findByCode(code)) {
    throw new AppError(409, 'BRANCH_CODE_IN_USE', 'Branch code is already registered');
  }
  return branches.create({ ...input, code });
}

export async function updateBranch(id, input) {
  const branch = await branches.findById(id);
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  const values = { ...input };
  if (values.code) {
    values.code = values.code.toUpperCase();
    if (values.code !== branch.code && await branches.findByCode(values.code)) {
      throw new AppError(409, 'BRANCH_CODE_IN_USE', 'Branch code is already registered');
    }
  }
  if (values.active === false && await InventoryWarehouse.count({
    where: { branchId: id, isPosDefault: true }
  })) {
    throw new AppError(409, 'DEFAULT_BRANCH_IN_USE', 'Cabang dengan gudang POS default tidak dapat dinonaktifkan');
  }
  await branch.update(values);
  return branch;
}

export async function validateBranchAssignments(branchIds, transaction) {
  if (!branchIds?.length) {
    throw new AppError(400, 'BRANCH_ASSIGNMENT_REQUIRED', 'At least one branch must be assigned');
  }
  const uniqueIds = [...new Set(branchIds)];
  const activeBranches = await branches.findActiveByIds(uniqueIds, { transaction });
  if (activeBranches.length !== uniqueIds.length) {
    throw new AppError(400, 'INVALID_BRANCH_ASSIGNMENT', 'One or more branches are unavailable');
  }
  return activeBranches;
}

export async function defaultBranchAssignment(transaction) {
  const branch = await StoreBranch.findOne({
    where: { code: 'MAIN', active: true },
    attributes: ['id'],
    transaction
  });
  if (!branch) {
    throw new AppError(500, 'DEFAULT_BRANCH_MISSING', 'Default branch is not configured');
  }
  return [branch.id];
}
