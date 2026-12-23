import { AppError } from '../utils/errors.js';
import { transactions } from '../repositories/transaction-manager.js';
import { BranchPermissionDataRepository } from '../repositories/branch-permission-data-repository.js';
const dataRepository = new BranchPermissionDataRepository();

export const BRANCH_ACTIONS = Object.freeze(['view', 'approve', 'change', 'export']);

export async function listUserBranchPermissions(userId) {
  const user = await dataRepository.listUserBranchPermissionsUserFindByPk(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const [assignments, policies] = await Promise.all(dataRepository.listUserBranchPermissionsCondition(userId));
  const byBranch = new Map(policies.map((policy) => [policy.branchId, policy]));
  const branches = await dataRepository.listUserBranchPermissionsStoreBranchFindAll(assignments);
  return branches.map((branch) => {
    const policy = byBranch.get(branch.id);
    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      configured: Boolean(policy),
      actions: policy?.actions ?? []
    };
  });
}

export async function replaceUserBranchPermissions(userId, input, actor) {
  const reason = input.changeReason?.trim() ?? '';
  if (reason.length < 5) {
    throw new AppError(400, 'BRANCH_PERMISSION_REASON_REQUIRED', 'Alasan perubahan izin cabang wajib diisi minimal 5 karakter');
  }

  return transactions.run(async (transaction) => {
    const user = await dataRepository.replaceUserBranchPermissionsUserFindByPk(userId, transaction);
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    const assignments = await dataRepository.replaceUserBranchPermissionsUserBranchAccessFindAll(userId, transaction);
    const assignedIds = new Set(assignments.map((assignment) => assignment.branchId));
    const requestedIds = input.branches.map((entry) => entry.branchId);
    if (requestedIds.some((branchId) => !assignedIds.has(branchId)) ||
        new Set(requestedIds).size !== assignedIds.size ||
        [...assignedIds].some((branchId) => !requestedIds.includes(branchId))) {
      throw new AppError(400, 'BRANCH_PERMISSION_ASSIGNMENT_MISMATCH', 'Izin harus diatur tepat untuk setiap cabang yang ditugaskan kepada pengguna');
    }

    const existing = await dataRepository.replaceUserBranchPermissionsUserBranchPermissionFindAll(userId, transaction);
    const previous = existing.map(({ branchId, actions }) => ({ branchId, actions: [...actions].sort() }));
    const next = input.branches.map(({ branchId, actions }) => ({ branchId, actions: [...new Set(actions)].sort() }));
    if (JSON.stringify(previous.sort((a, b) => a.branchId.localeCompare(b.branchId))) ===
        JSON.stringify(next.sort((a, b) => a.branchId.localeCompare(b.branchId)))) {
      return listUserBranchPermissions(userId);
    }

    await dataRepository.replaceUserBranchPermissionsUserBranchPermissionDestroy(userId, transaction);
    await dataRepository.replaceUserBranchPermissionsUserBranchPermissionBulkCreate(input, userId, actor, transaction);
    await dataRepository.replaceUserBranchPermissionsAuditLogCreate(actor, userId, reason, transaction);

    return input.branches.map((entry) => ({
      branchId: entry.branchId,
      configured: true,
      actions: [...new Set(entry.actions)].sort()
    }));
  });
}

export async function isBranchActionAllowed(userId, branchId, action) {
  const policy = await dataRepository.isBranchActionAllowedUserBranchPermissionFindOne(userId, branchId);
  return !policy || policy.actions.includes(action);
}
