import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const redactExcerpt = (value) => String(value ?? '')
  .replace(/(authorization|access[_-]?token|refresh[_-]?token|api[_-]?key|secret|password|token)([\s"'=:+]+)[^\s,"'}&]+/gi, '$1$2[REDACTED]')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
  .replace(/\+?\d[\d ().-]{7,}\d/g, '[PHONE]')
  .slice(0, 1000);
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
  async deliver({ endpoint, eventName, payload, deliveryId = randomUUID(), attempts = 0 }) {
    const body = JSON.stringify({ id: deliveryId, event: eventName, createdAt: new Date().toISOString(), data: payload });
    const signature = createHmac('sha256', endpoint.secret).update(body).digest('hex');
    let responseStatus = null;
    let excerpt = '';
    let status = 'failed';
    try {
      const endpointUrl = await safeEndpoint(endpoint.url);
      const response = await fetch(endpointUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-retail-event': eventName, 'x-retail-signature': `sha256=${signature}`, 'x-retail-delivery': deliveryId }, body, signal: AbortSignal.timeout(10000), redirect: 'error' });
      responseStatus = response.status;
      excerpt = redactExcerpt(await response.text());
      if (response.ok) status = 'delivered';
    } catch (error) { excerpt = redactExcerpt(error?.message ?? 'Delivery failed'); }
    const attemptCount = attempts + 1;
    const exhausted = status !== 'delivered' && attemptCount >= 8;
    const finalStatus = exhausted ? 'dead' : status;
    const nextAttemptAt = new Date(Date.now() + Math.min(60, 2 ** attemptCount) * 60_000);
    await sequelize.query(`UPDATE integration_webhook_deliveries SET status=:status,attempts=:attempts,response_status=:responseStatus,
      response_excerpt=:excerpt,next_attempt_at=:nextAttemptAt,delivered_at=:deliveredAt,updated_at=now() WHERE id=:id`, {
      replacements: { id: deliveryId, status: finalStatus, attempts: attemptCount, responseStatus, excerpt, nextAttemptAt, deliveredAt: finalStatus === 'delivered' ? new Date() : null }
    });
    return { id: deliveryId, status: finalStatus, responseStatus, attempts: attemptCount };
  },
  async dispatch(eventName, payload, endpointId = null) {
    const endpointClause = endpointId ? ' AND id=:endpointId' : '';
    const [endpoints] = await sequelize.query(`SELECT id,url,secret FROM integration_webhook_endpoints WHERE active=true AND :eventName=ANY(events)${endpointClause}`, { replacements: { eventName, ...(endpointId ? { endpointId } : {}) } });
    const deliveries = await Promise.all(endpoints.map(async (endpoint) => {
      const id = randomUUID();
      await sequelize.query(`INSERT INTO integration_webhook_deliveries (id,endpoint_id,event_name,payload,status,next_attempt_at)
        VALUES (:id,:endpointId,:eventName,CAST(:payload AS jsonb),'sending',now())`, {
        replacements: { id, endpointId: endpoint.id, eventName, payload: JSON.stringify(payload) }
      });
      return this.deliver({ endpoint, eventName, payload, deliveryId: id }).catch(() => null);
    }));
    return deliveries;
  },
  async retryDelivery(id) {
    const [rows] = await sequelize.query(`SELECT d.id,d.endpoint_id AS "endpointId",d.event_name AS "eventName",d.payload,d.attempts,d.status,
      e.url,e.secret,e.active FROM integration_webhook_deliveries d JOIN integration_webhook_endpoints e ON e.id=d.endpoint_id WHERE d.id=:id`, { replacements: { id } });
    const item = rows[0];
    if (!item || !item.active || !['failed','dead','pending'].includes(item.status)) throw new AppError(404, 'DELIVERY_NOT_RETRYABLE', 'Pengiriman atau endpoint aktif tidak ditemukan');
    if (item.attempts >= 8) throw new AppError(409, 'DELIVERY_ATTEMPTS_EXHAUSTED', 'Pengiriman mencapai batas percobaan');
    await sequelize.query(`UPDATE integration_webhook_deliveries SET status='sending',next_attempt_at=now(),updated_at=now() WHERE id=:id`, { replacements: { id } });
    return this.deliver({ endpoint: { id: item.endpointId, url: item.url, secret: item.secret }, eventName: item.eventName, payload: item.payload, deliveryId: item.id, attempts: item.attempts });
  },
  async retryDueDeliveries(limit = 20) {
    await sequelize.query(`UPDATE integration_webhook_deliveries SET status='failed',next_attempt_at=now()
      WHERE status='sending' AND updated_at<now()-interval '2 minutes' AND attempts<8`);
    const [rows] = await sequelize.query(`WITH due AS (
        SELECT d.id FROM integration_webhook_deliveries d
        JOIN integration_webhook_endpoints e ON e.id=d.endpoint_id AND e.active=true
        WHERE d.status IN ('pending','failed') AND d.attempts<8 AND d.next_attempt_at<=now()
        ORDER BY d.next_attempt_at,d.created_at LIMIT :limit FOR UPDATE OF d SKIP LOCKED
      ) UPDATE integration_webhook_deliveries d SET status='sending',updated_at=now()
        FROM due WHERE d.id=due.id
        RETURNING d.id,d.endpoint_id AS "endpointId",d.event_name AS "eventName",d.payload,d.attempts`, {
      replacements: { limit: Math.min(Math.max(Number(limit) || 20, 1), 100) }
    });
    for (const item of rows) {
      const [endpoints] = await sequelize.query(`SELECT id,url,secret FROM integration_webhook_endpoints WHERE id=:id AND active=true`, { replacements: { id: item.endpointId } });
      if (!endpoints[0]) continue;
      await this.deliver({ endpoint: endpoints[0], eventName: item.eventName, payload: item.payload, deliveryId: item.id, attempts: item.attempts });
    }
    await sequelize.query(`UPDATE integration_webhook_deliveries SET status='dead' WHERE status IN ('pending','failed') AND attempts>=8`);
    return rows.length;
  }
};
