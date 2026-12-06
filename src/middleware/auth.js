import { verifyAccessToken } from '../services/auth-service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { AppError } from '../utils/errors.js';

export const authenticate = asyncHandler(async (request, response, next) => {
  const authorization = request.get('authorization');
  if (!authorization?.startsWith('Bearer ')) throw new AppError(401, 'UNAUTHORIZED', 'Bearer token is required');
  request.user = await verifyAccessToken(authorization.slice(7));
  next();
});

export const authorize = (...roles) => (request, response, next) => {
  if (!request.user || !roles.includes(request.user.role)) {
    return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
  }
  return next();
};
