import { exportAuditLogs, listAuditLogs } from '../services/audit-log-service.js';
import { asyncHandler } from '../utils/async-handler.js';

const exportFields = [
  ['timestamp', 'createdAt'],
  ['user_id', 'userId'],
  ['role', 'actorRole'],
  ['action', 'action'],
  ['resource_type', 'resourceType'],
  ['resource_id', 'resourceId'],
  ['method', 'method'],
  ['path', 'path'],
  ['status_code', 'statusCode'],
  ['outcome', 'outcome'],
  ['changed_fields', 'changedFields'],
  ['change_reason', 'changeReason'],
  ['ip_address', 'ipAddress'],
  ['user_agent', 'userAgent'],
  ['request_id', 'requestId']
];

function csvCell(value) {
  const text = value === null || value === undefined
    ? ''
    : Array.isArray(value) || typeof value === 'object' ? JSON.stringify(value) : String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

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
      changeReason: entry.changeReason ?? null,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      requestId: entry.requestId,
      createdAt: entry.createdAt
    }))
  });
});

export const exportCsv = asyncHandler(async (request, response) => {
  const rows = await exportAuditLogs(request.validatedQuery);
  const csv = [
    exportFields.map(([header]) => csvCell(header)).join(','),
    ...rows.map((entry) => exportFields.map(([, field]) => csvCell(entry[field])).join(','))
  ].join('\r\n');
  const from = new Date(request.validatedQuery.from).toISOString().slice(0, 10);
  const to = new Date(request.validatedQuery.to).toISOString().slice(0, 10);
  response
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="audit-logs-${from}-to-${to}.csv"`)
    .send(`\uFEFF${csv}`);
});
