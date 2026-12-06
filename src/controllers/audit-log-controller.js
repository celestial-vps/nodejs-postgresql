import { listAuditLogs } from '../services/audit-log-service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const list = asyncHandler(async (request, response) => {
  const result = await listAuditLogs(request.validatedQuery);
  response.json({
    ...result,
    data: result.data.map((entry) => ({
      id: entry.id,
      userId: entry.userId,
      actorRole: entry.actorRole,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      method: entry.method,
      path: entry.path,
      statusCode: entry.statusCode,
      outcome: entry.outcome,
      changedFields: entry.changedFields,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      requestId: entry.requestId,
      createdAt: entry.createdAt
    }))
  });
});
