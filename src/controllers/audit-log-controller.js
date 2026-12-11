import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { iterateAuditLogExport, listAuditLogs } from '../services/audit-log-service.js';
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
  const auditRows = iterateAuditLogExport(request.validatedQuery);
  const firstRecord = await auditRows.next();
  const formatRow = (entry) => `${exportFields.map(([, field]) => csvCell(entry[field])).join(',')}\r\n`;
  async function* csvRows() {
    yield `\uFEFF${exportFields.map(([header]) => csvCell(header)).join(',')}\r\n`;
    if (!firstRecord.done) yield formatRow(firstRecord.value);
    for await (const entry of auditRows) yield formatRow(entry);
  }
  const stream = Readable.from(csvRows());
  const iterator = stream[Symbol.asyncIterator]();
  const firstChunk = await iterator.next();
  const from = new Date(request.validatedQuery.from).toISOString().slice(0, 10);
  const to = new Date(request.validatedQuery.to).toISOString().slice(0, 10);
  response
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="audit-logs-${from}-to-${to}.csv"`)
    .set('Cache-Control', 'no-store');
  if (!firstChunk.done) response.write(firstChunk.value);
  await pipeline(Readable.from({ async *[Symbol.asyncIterator]() {
    let item;
    while (!(item = await iterator.next()).done) yield item.value;
  } }), response);
});
