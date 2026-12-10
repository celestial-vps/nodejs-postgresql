import { logger } from '../config/logger.js';
import { AuditLogRepository } from '../repositories/audit-log-repository.js';

const repository = new AuditLogRepository();
const writeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function identifyAction(request) {
  const segments = request.path.split('/').filter(Boolean);
  const isWebhook = segments[0] === 'webhooks';
  const resourceSegment = segments[isWebhook ? 1 : 2] ?? 'unknown';
  const resourceType = isWebhook
    ? 'payment'
    : ({
        'user-roles': 'role',
        products: 'product',
        users: 'user',
        sales: 'sale',
        notifications: 'notification'
      }[resourceSegment] ?? resourceSegment.replace(/s$/, ''));
  const tail = segments.at(-1);
  let action;

  if (resourceType === 'auth') action = `auth.${tail ?? 'unknown'}`;
  else if (isWebhook) action = 'payment.webhook';
  else if (resourceType === 'product' && tail === 'stock') action = 'product.stock_adjust';
  else if (resourceType === 'product' && tail === 'image') action = 'product.image_upload';
  else if (resourceType === 'notification' && tail === 'devices') {
    action = `notification.device_${request.method === 'DELETE' ? 'delete' : 'register'}`;
  } else {
    const verb = request.method === 'POST'
      ? (segments.length > (isWebhook ? 2 : 3) ? 'execute' : 'create')
      : request.method === 'DELETE' ? 'delete' : 'update';
    action = `${resourceType}.${verb}`;
  }

  return { action, resourceType };
}

export function createAuditTrailMiddleware({
  auditRepository = repository,
  log = logger
} = {}) {
  return (request, response, next) => {
    if (!writeMethods.has(request.method) ||
      (!request.path.startsWith('/api/v1/') && !request.path.startsWith('/webhooks/')) ||
      request.path.startsWith('/api/v1/audit-logs')) {
      return next();
    }

    const { action, resourceType } = identifyAction(request);
    response.on('finish', () => {
      const user = request.user;
      const pathSegments = request.path.split('/').filter(Boolean);
      const resourceId = request.params?.id ??
        (resourceType === 'payment'
          ? request.body?.external_id
          : response.locals.auditResourceId ?? pathSegments[3]);
      const changedFields = request.body && typeof request.body === 'object'
        ? Object.keys(request.body).filter((field) => ![
            'password', 'refreshToken', 'token', 'challengeToken', 'code', 'secret'
          ].includes(field))
        : [];
      const statusCode = response.statusCode;
      const entry = {
        userId: user?.id ?? null,
        actorRole: user?.role ?? null,
        action,
        resourceType,
        resourceId: resourceId ? String(resourceId).slice(0, 120) : null,
        method: request.method,
        path: request.path.slice(0, 500),
        statusCode,
        outcome: statusCode < 400 ? 'success' : 'failure',
        changedFields,
        changeReason: typeof request.body?.changeReason === 'string'
          ? request.body.changeReason.trim().slice(0, 1000)
          : null,
        ipAddress: request.ip?.slice(0, 64) ?? null,
        userAgent: request.get('user-agent')?.slice(0, 500) ?? null,
        requestId: request.id ? String(request.id).slice(0, 120) : null
      };

      void auditRepository.create(entry).catch((error) => {
        log.error({ err: error, action, requestId: entry.requestId }, 'audit trail write failed');
      });
    });

    const originalJson = response.json;
    response.json = function auditedJson(body) {
      const resource = body?.data;
      if (resource && typeof resource === 'object' && typeof resource.id === 'string') {
        response.locals.auditResourceId = resource.id;
      }
      return originalJson.call(this, body);
    };

    return next();
  };
}
