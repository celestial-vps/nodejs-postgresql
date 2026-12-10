import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const isPrivateAddress = (address) => {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const value = address.toLowerCase();
  return value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:192.168.');
};
const safeEndpoint = async (url) => {
  let parsed;
  try { parsed = new URL(url); } catch { throw new AppError(400, 'INVALID_WEBHOOK_URL', 'URL webhook tidak valid'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hostname.endsWith('.local')) {
    throw new AppError(400, 'INVALID_WEBHOOK_URL', 'Webhook harus menggunakan HTTPS dan host publik');
  }
  const addresses = isIP(parsed.hostname) ? [{ address: parsed.hostname }] : await lookup(parsed.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new AppError(400, 'INVALID_WEBHOOK_URL', 'Webhook tidak boleh menunjuk ke alamat jaringan privat');
  return parsed.toString();
};

export const integrationService = {
  async createApiKey({ name, scopes = [], rateLimitPerMinute = 120, expiresAt = null, createdBy }) {
    const secret = `rk_${randomBytes(32).toString('base64url')}`;
    const id = randomUUID();
    await sequelize.query(`INSERT INTO integration_api_keys (id,name,key_prefix,secret_hash,scopes,rate_limit_per_minute,expires_at,created_by)
      VALUES (:id,:name,:prefix,:hash,:scopes,:rateLimit,:expiresAt,:createdBy)`, {
      replacements: { id, name, prefix: secret.slice(0, 11), hash: hash(secret), scopes, rateLimit: rateLimitPerMinute, expiresAt, createdBy }
    });
    return { id, name, key: secret, keyPrefix: secret.slice(0, 11), scopes, rateLimitPerMinute, expiresAt };
  },
  async listApiKeys() {
    const [rows] = await sequelize.query(`SELECT id,name,key_prefix AS "keyPrefix",scopes,
      rate_limit_per_minute AS "rateLimitPerMinute",last_used_at AS "lastUsedAt",expires_at AS "expiresAt",
      revoked_at AS "revokedAt",created_at AS "createdAt" FROM integration_api_keys ORDER BY created_at DESC`);
    return rows;
  },
  async revokeApiKey(id) {
    const [, meta] = await sequelize.query('UPDATE integration_api_keys SET revoked_at=now(),updated_at=now() WHERE id=:id AND revoked_at IS NULL', { replacements: { id } });
    if (!meta?.rowCount) throw new AppError(404, 'API_KEY_NOT_FOUND', 'API key aktif tidak ditemukan');
  },
  async createWebhook({ name, url, secret, events = [], createdBy }) {
    const id = randomUUID();
    const safeUrl = await safeEndpoint(url);
    const sharedSecret = secret || randomBytes(32).toString('base64url');
    await sequelize.query(`INSERT INTO integration_webhook_endpoints (id,name,url,secret,events,created_by)
      VALUES (:id,:name,:url,:secret,:events,:createdBy)`, { replacements: { id, name, url: safeUrl, secret: sharedSecret, events, createdBy } });
    return { id, name, url: safeUrl, secret: sharedSecret, events, active: true };
  },
  async listWebhooks() {
    const [rows] = await sequelize.query(`SELECT id,name,url,events,active,created_at AS "createdAt" FROM integration_webhook_endpoints ORDER BY created_at DESC`);
    return rows;
  },
  async updateWebhook(id, changes) {
    if (changes.url) changes.url = await safeEndpoint(changes.url);
    const columns = { name: 'name', url: 'url', events: 'events', active: 'active' };
    const entries = Object.entries(changes).filter(([key]) => columns[key]);
    if (!entries.length) throw new AppError(400, 'EMPTY_UPDATE', 'Tidak ada perubahan webhook');
    const assignments = entries.map(([key]) => `${columns[key]}=:${key}`).join(',');
    const [, meta] = await sequelize.query(`UPDATE integration_webhook_endpoints SET ${assignments},updated_at=now() WHERE id=:id`, { replacements: { ...Object.fromEntries(entries), id } });
    if (!meta?.rowCount) throw new AppError(404, 'WEBHOOK_NOT_FOUND', 'Webhook tidak ditemukan');
  },
  async listDeliveries(limit = 100) {
    const [rows] = await sequelize.query(`SELECT d.id,d.endpoint_id AS "endpointId",e.name AS "endpointName",d.event_name AS "eventName",
      d.status,d.attempts,d.response_status AS "responseStatus",d.response_excerpt AS "responseExcerpt",
      d.next_attempt_at AS "nextAttemptAt",d.delivered_at AS "deliveredAt",d.created_at AS "createdAt"
      FROM integration_webhook_deliveries d LEFT JOIN integration_webhook_endpoints e ON e.id=d.endpoint_id
      ORDER BY d.created_at DESC LIMIT :limit`, { replacements: { limit: Math.min(Math.max(Number(limit) || 100, 1), 500) } });
    return rows;
  },
  async deliver({ endpoint, eventName, payload, deliveryId = randomUUID() }) {
    const body = JSON.stringify({ id: deliveryId, event: eventName, createdAt: new Date().toISOString(), data: payload });
    const signature = createHmac('sha256', endpoint.secret).update(body).digest('hex');
    let responseStatus = null;
    let excerpt = '';
    let status = 'failed';
    try {
      const endpointUrl = await safeEndpoint(endpoint.url);
      const response = await fetch(endpointUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-retail-event': eventName, 'x-retail-signature': `sha256=${signature}`, 'x-retail-delivery': deliveryId }, body, signal: AbortSignal.timeout(10000), redirect: 'error' });
      responseStatus = response.status;
      excerpt = (await response.text()).slice(0, 1000);
      if (response.ok) status = 'delivered';
    } catch (error) { excerpt = String(error?.message ?? 'Delivery failed').slice(0, 1000); }
    const attempts = (endpoint.attempts ?? 0) + 1;
    const nextAttemptAt = new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000);
    await sequelize.query(`INSERT INTO integration_webhook_deliveries (id,endpoint_id,event_name,payload,status,attempts,response_status,response_excerpt,next_attempt_at,delivered_at)
      VALUES (:id,:endpointId,:eventName,CAST(:payload AS jsonb),:status,:attempts,:responseStatus,:excerpt,:nextAttemptAt,:deliveredAt)`, {
      replacements: { id: deliveryId, endpointId: endpoint.id, eventName, payload: JSON.stringify(payload), status, attempts, responseStatus, excerpt, nextAttemptAt, deliveredAt: status === 'delivered' ? new Date() : null }
    });
    return { id: deliveryId, status, responseStatus, attempts };
  },
  async dispatch(eventName, payload, endpointId = null) {
    const endpointClause = endpointId ? ' AND id=:endpointId' : '';
    const [endpoints] = await sequelize.query(`SELECT id,url,secret FROM integration_webhook_endpoints WHERE active=true AND :eventName=ANY(events)${endpointClause}`, { replacements: { eventName, ...(endpointId ? { endpointId } : {}) } });
    return Promise.all(endpoints.map((endpoint) => this.deliver({ endpoint, eventName, payload }).catch(() => null)));
  },
  async retryDelivery(id) {
    const [rows] = await sequelize.query(`SELECT d.id,d.endpoint_id AS "endpointId",d.event_name AS "eventName",d.payload,d.attempts,
      e.url,e.secret,e.active FROM integration_webhook_deliveries d JOIN integration_webhook_endpoints e ON e.id=d.endpoint_id WHERE d.id=:id`, { replacements: { id } });
    const item = rows[0];
    if (!item || !item.active) throw new AppError(404, 'DELIVERY_NOT_RETRYABLE', 'Pengiriman atau endpoint aktif tidak ditemukan');
    return this.deliver({ endpoint: { id: item.endpointId, url: item.url, secret: item.secret, attempts: item.attempts }, eventName: item.eventName, payload: item.payload });
  }
};
