import { randomUUID } from 'node:crypto';
import { PosProductivityRepository } from '../repositories/pos-productivity-repository.js';

const repository = new PosProductivityRepository();

export const posProductivityAudit = (request, response, next) => {
  response.on('finish', () => {
    if (!request.user?.id) return;
    const endpoint = String(request.originalUrl || request.url || '').split('?')[0].slice(0, 180);
    const action = request.method === 'GET'
      ? (endpoint.endsWith('.csv') || endpoint.includes('/export') ? 'export' : 'read')
      : 'write';
    repository.recordAuditEvent({
      id: randomUUID(), actorId: request.user.id, action, endpoint,
      statusCode: response.statusCode, ipAddress: request.ip || null
    }).catch(() => {});
  });
  next();
};
