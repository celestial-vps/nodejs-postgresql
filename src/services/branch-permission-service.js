import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AuditLog, StoreBranch, User, UserBranchAccess, UserBranchPermission } from '../config/models.js';
import { AppError } from '../utils/errors.js';

export const BRANCH_ACTIONS = Object.freeze(['view', 'approve', 'change', 'export']);

export async function listUserBranchPermissions(userId) {
  const user = await User.findByPk(userId, { attributes: ['id'] });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const [assignments, policies] = await Promise.all([
    UserBranchAccess.findAll({ where: { userId }, attributes: ['branchId'] }),
    UserBranchPermission.findAll({
      where: { userId },
      include: [{ model: StoreBranch, as: 'branch', attributes: ['id', 'code', 'name'] }],
      order: [['branchId', 'ASC']]
    })
  ]);
  const byBranch = new Map(policies.map((policy) => [policy.branchId, policy]));
  const branches = await StoreBranch.findAll({
    where: { id: { [Op.in]: assignments.map((assignment) => assignment.branchId) }, active: true },
    attributes: ['id', 'code', 'name'],
    order: [['name', 'ASC']]
  });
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

  return sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    const assignments = await UserBranchAccess.findAll({
      where: { userId },
      attributes: ['branchId'],
      transaction
    });
    const assignedIds = new Set(assignments.map((assignment) => assignment.branchId));
    const requestedIds = input.branches.map((entry) => entry.branchId);
    if (requestedIds.some((branchId) => !assignedIds.has(branchId)) ||
        new Set(requestedIds).size !== assignedIds.size ||
        [...assignedIds].some((branchId) => !requestedIds.includes(branchId))) {
      throw new AppError(400, 'BRANCH_PERMISSION_ASSIGNMENT_MISMATCH', 'Izin harus diatur tepat untuk setiap cabang yang ditugaskan kepada pengguna');
    }

    const existing = await UserBranchPermission.findAll({ where: { userId }, transaction });
    const previous = existing.map(({ branchId, actions }) => ({ branchId, actions: [...actions].sort() }));
    const next = input.branches.map(({ branchId, actions }) => ({ branchId, actions: [...new Set(actions)].sort() }));
    if (JSON.stringify(previous.sort((a, b) => a.branchId.localeCompare(b.branchId))) ===
        JSON.stringify(next.sort((a, b) => a.branchId.localeCompare(b.branchId)))) {
      return listUserBranchPermissions(userId);
    }

    await UserBranchPermission.destroy({ where: { userId }, transaction });
    await UserBranchPermission.bulkCreate(input.branches.map(({ branchId, actions }) => ({
      userId,
      branchId,
      actions: [...new Set(actions)],
      updatedBy: actor.id
    })), { transaction });
    await AuditLog.create({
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

    return input.branches.map((entry) => ({
      branchId: entry.branchId,
      configured: true,
      actions: [...new Set(entry.actions)].sort()
    }));
  });
}

export async function isBranchActionAllowed(userId, branchId, action) {
  const policy = await UserBranchPermission.findOne({
    where: { userId, branchId },
    attributes: ['actions']
  });
  return !policy || policy.actions.includes(action);
}
