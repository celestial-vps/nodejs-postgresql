import { verifyAccessToken } from '../services/auth-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';
import { UserRole } from '../config/models.js';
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

export const requireUnscopedAccess = (request, response, next) => {
  if (Array.isArray(request.branchIds)) {
    return next(new AppError(403, 'BRANCH_SCOPE_UNSUPPORTED', 'Modul ini belum mendukung pembatasan data per cabang'));
  }
  return next();
};
