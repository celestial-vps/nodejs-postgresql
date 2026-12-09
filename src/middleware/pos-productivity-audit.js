import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';

export const posProductivityAudit = (request, response, next) => {
  response.on('finish', () => {
    if (!request.user?.id) return;
    const endpoint = String(request.originalUrl || request.url || '').split('?')[0].slice(0, 180);
    const action = request.method === 'GET'
      ? (endpoint.endsWith('.csv') || endpoint.includes('/export') ? 'export' : 'read')
      : 'write';
    sequelize.query(`
      INSERT INTO pos_productivity_audit_events(id, actor_id, action, endpoint, status_code, ip_address)
      VALUES(:id, :actorId, :action, :endpoint, :statusCode, :ipAddress::inet)`,
    {
      replacements: {
        id: randomUUID(), actorId: request.user.id, action, endpoint,
        statusCode: response.statusCode, ipAddress: request.ip || null
      }
    }).catch(() => {});
  });
  next();
};
