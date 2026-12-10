import { verifyAccessToken } from '../services/auth-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';
import { InventoryApproval, InventoryWarehouse, Sale, UserBranchPermission, UserRole } from '../config/models.js';
import { listUserBranchIds } from '../services/branch-access-service.js';

export const authenticate = asyncHandler(async (request, response, next) => {
  const authorization = request.get('authorization');
  if (!authorization?.startsWith('Bearer ')) throw new AppError(401, 'UNAUTHORIZED', 'Bearer token is required');
  request.user = await verifyAccessToken(authorization.slice(7));
  next();
});

export const optionalAuthenticate = asyncHandler(async (request, response, next) => {
  const authorization = request.get('authorization');
  if (!authorization) return next();
  if (!authorization.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Bearer token is required');
  }
  request.user = await verifyAccessToken(authorization.slice(7));
  return next();
});

export const authorize = (...roles) => (request, response, next) => {
  if (!request.user || !roles.includes(request.user.role)) {
    return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
  }
  return next();
};

export const authorizePermission = (permission) => asyncHandler(async (request, response, next) => {
  if (!request.user) throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
  if (request.user.role === 'admin') return next();

  const role = await UserRole.findOne({
    where: { code: request.user.role, active: true },
    attributes: ['permissions']
  });
  const permissions = Array.isArray(role?.permissions) ? role.permissions : [];
  const canViewApprovals = permission === 'inventory.approvals.view'
    && permissions.includes('inventory.approvals.decide');
  if (!permissions.includes(permission) && !canViewApprovals) {
    throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
  }
  return next();
});

export const attachBranchScope = asyncHandler(async (request, response, next) => {
  request.branchIds = await listUserBranchIds(request.user);
  return next();
});

export const authorizeBranchAction = (action, { resolveBranchIds } = {}) => asyncHandler(async (request, response, next) => {
  if (!['view', 'approve', 'change', 'export'].includes(action)) {
    throw new AppError(500, 'INVALID_BRANCH_ACTION', 'Branch action is not supported');
  }
  if (!request.user) throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
  if (request.user.role === 'admin') return next();

  const requestedBranchId = request.validatedQuery?.branchId ?? request.body?.branchId;
  let branchIds = resolveBranchIds
    ? await resolveBranchIds(request)
    : requestedBranchId
      ? [requestedBranchId]
      : request.branchIds;
  if (!Array.isArray(branchIds)) return next();
  if (requestedBranchId && Array.isArray(request.branchIds) &&
      !request.branchIds.some((id) => String(id).toLowerCase() === String(requestedBranchId).toLowerCase())) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }
  if (Array.isArray(request.branchIds) && branchIds.some((branchId) =>
    !request.branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase()))) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }

  const policies = branchIds.length
    ? await UserBranchPermission.findAll({
      where: { userId: request.user.id, branchId: branchIds },
      attributes: ['branchId', 'actions']
    })
    : [];
  const policyByBranch = new Map(policies.map((policy) => [String(policy.branchId).toLowerCase(), policy.actions]));
  const allowedBranchIds = branchIds.filter((branchId) => {
    const actions = policyByBranch.get(String(branchId).toLowerCase());
    return !actions || actions.includes(action);
  });

  if (requestedBranchId) {
    if (!allowedBranchIds.some((id) => String(id).toLowerCase() === String(requestedBranchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACTION_DENIED', `Izin ${action} tidak tersedia untuk cabang ini`);
    }
    request.branchIds = [requestedBranchId];
  } else if (typeof resolveBranchIds === 'function') {
    if (!allowedBranchIds.length) throw new AppError(403, 'BRANCH_ACTION_DENIED', `Izin ${action} tidak tersedia untuk cabang ini`);
    request.branchIds = allowedBranchIds;
  } else {
    request.branchIds = allowedBranchIds;
  }
  return next();
});

export const authorizeInventoryApprovalBranchAction = (action) => authorizeBranchAction(action, {
  resolveBranchIds: async (request) => {
    const approval = await InventoryApproval.findByPk(request.params.id, { attributes: ['id', 'branchId'] });
    if (!approval) throw new AppError(404, 'INVENTORY_APPROVAL_NOT_FOUND', 'Permintaan persetujuan tidak ditemukan');
    return approval.branchId ? [approval.branchId] : [];
  }
});

export const authorizeWarehouseBranchAction = (action, warehouseIdResolver = (request) =>
  request.validatedQuery?.warehouseId ?? request.body?.warehouseId) => authorizeBranchAction(action, {
  resolveBranchIds: async (request) => {
    const warehouseId = await warehouseIdResolver(request);
    const warehouse = warehouseId
      ? await InventoryWarehouse.findByPk(warehouseId, { attributes: ['id', 'branchId'] })
      : null;
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    return [warehouse.branchId];
  }
});

export const authorizeSaleBranchAction = (action) => authorizeBranchAction(action, {
  resolveBranchIds: async (request) => {
    const sale = await Sale.findByPk(request.params.id, { attributes: ['id', 'warehouseId'] });
    if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
    const warehouse = await InventoryWarehouse.findByPk(sale.warehouseId, { attributes: ['id', 'branchId'] });
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Gudang transaksi tidak ditemukan');
    return [warehouse.branchId];
  }
});

export const applyRequestedBranchScope = (request, response, next) => {
  const branchId = request.validatedQuery?.branchId ?? request.body?.branchId;
  if (!branchId) return next();
  const normalizedBranchId = String(branchId).toLowerCase();
  if (Array.isArray(request.branchIds) && !request.branchIds.some((id) => String(id).toLowerCase() === normalizedBranchId)) {
    return next(new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini'));
  }
  request.branchIds = [normalizedBranchId];
  return next();
};

export const requireSingleBranchForScopedReport = (request, response, next) => {
  if (!Array.isArray(request.branchIds)) return next();
  const branchId = request.body?.branchId;
  if (branchId) return next();
  if (request.branchIds.length === 1) {
    request.body.branchId = request.branchIds[0];
    return next();
  }
  return next(new AppError(400, 'REPORT_BRANCH_REQUIRED', 'Pilih satu cabang untuk laporan terjadwal'));
};

export const requireUnscopedAccess = (request, response, next) => {
  if (Array.isArray(request.branchIds)) {
    return next(new AppError(403, 'BRANCH_SCOPE_UNSUPPORTED', 'Modul ini belum mendukung pembatasan data per cabang'));
  }
  return next();
};
