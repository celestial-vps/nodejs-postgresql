import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { IntegrationRepository } from '../repositories/integration-repository.js';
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

/** A delivery is retried with exponential backoff (capped at 60 minutes) and marked dead after this many attempts. */
const MAX_ATTEMPTS = 8;
const repository = new IntegrationRepository();
const apiKeyDto = (row) => ({
  id: row.id, name: row.name, keyPrefix: row.keyPrefix, scopes: row.scopes, rateLimitPerMinute: row.rateLimitPerMinute,
  lastUsedAt: row.lastUsedAt, expiresAt: row.expiresAt, revokedAt: row.revokedAt, createdAt: row.createdAt
});
const deliveryDto = (row) => ({
  id: row.id, endpointId: row.endpointId, endpointName: row.endpoint?.name ?? null, eventName: row.eventName,
  status: row.status, attempts: row.attempts, responseStatus: row.responseStatus, responseExcerpt: row.responseExcerpt,
  nextAttemptAt: row.nextAttemptAt, deliveredAt: row.deliveredAt, createdAt: row.createdAt
});

export const integrationService = {
  /** The plain key is returned only here; the database keeps its SHA-256. */
  async createApiKey({ name, scopes = [], rateLimitPerMinute = 120, expiresAt = null, createdBy }) {
    const secret = `rk_${randomBytes(32).toString('base64url')}`;
    const row = await repository.createApiKey({
      name, keyPrefix: secret.slice(0, 11), secretHash: hash(secret), scopes, rateLimitPerMinute, expiresAt, createdBy
    });
    return { id: row.id, name, key: secret, keyPrefix: secret.slice(0, 11), scopes, rateLimitPerMinute, expiresAt };
  },
  async listApiKeys() {
    return (await repository.listApiKeys()).map(apiKeyDto);
  },
  async revokeApiKey(id) {
    if (!await repository.revokeApiKey(id)) throw new AppError(404, 'API_KEY_NOT_FOUND', 'API key aktif tidak ditemukan');
  },
  async createWebhook({ name, url, secret, events = [], createdBy }) {
    const safeUrl = await safeEndpoint(url);
    const sharedSecret = secret || randomBytes(32).toString('base64url');
    const row = await repository.createWebhook({ name, url: safeUrl, secret: sharedSecret, events, createdBy });
    return { id: row.id, name, url: safeUrl, secret: sharedSecret, events, active: true };
  },
  listWebhooks() {
    return repository.listWebhooks();
  },
  async updateWebhook(id, changes) {
    const values = Object.fromEntries(['name', 'url', 'events', 'active'].filter((key) => changes[key] !== undefined).map((key) => [key, changes[key]]));
    if (!Object.keys(values).length) throw new AppError(400, 'EMPTY_UPDATE', 'Tidak ada perubahan webhook');
    if (values.url) values.url = await safeEndpoint(values.url);
    if (!await repository.updateWebhook(id, values)) throw new AppError(404, 'WEBHOOK_NOT_FOUND', 'Webhook tidak ditemukan');
  },
  async listDeliveries(limit = 100) {
    return (await repository.listDeliveries(Math.min(Math.max(Number(limit) || 100, 1), 500))).map(deliveryDto);
  },
  /** Posts the signed event once and records the outcome; the URL is re-checked against private networks each time. */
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
    const finalStatus = status !== 'delivered' && attemptCount >= MAX_ATTEMPTS ? 'dead' : status;
    await repository.updateDelivery(deliveryId, {
      status: finalStatus,
      attempts: attemptCount,
      responseStatus,
      responseExcerpt: excerpt,
      nextAttemptAt: new Date(Date.now() + Math.min(60, 2 ** attemptCount) * 60_000),
      deliveredAt: finalStatus === 'delivered' ? new Date() : null
    });
    return { id: deliveryId, status: finalStatus, responseStatus, attempts: attemptCount };
  },
  async dispatch(eventName, payload, endpointId = null) {
    const endpoints = await repository.findSubscribedEndpoints(eventName, endpointId);
    return Promise.all(endpoints.map(async (endpoint) => {
      const delivery = await repository.createDelivery({ endpointId: endpoint.id, eventName, payload, status: 'sending' });
      return this.deliver({ endpoint, eventName, payload, deliveryId: delivery.id }).catch(() => null);
    }));
  },
  async retryDelivery(id) {
    const item = await repository.findDeliveryWithEndpoint(id);
    if (!item || !item.endpoint.active || !['failed', 'dead', 'pending'].includes(item.status)) {
      throw new AppError(404, 'DELIVERY_NOT_RETRYABLE', 'Pengiriman atau endpoint aktif tidak ditemukan');
    }
    if (item.attempts >= MAX_ATTEMPTS) throw new AppError(409, 'DELIVERY_ATTEMPTS_EXHAUSTED', 'Pengiriman mencapai batas percobaan');
    await repository.updateDelivery(id, { status: 'sending', nextAttemptAt: new Date() });
    return this.deliver({
      endpoint: { id: item.endpointId, url: item.endpoint.url, secret: item.endpoint.secret },
      eventName: item.eventName, payload: item.payload, deliveryId: item.id, attempts: item.attempts
    });
  },
  /** Cron entry point: retries due deliveries and returns how many were claimed. */
  async retryDueDeliveries(limit = 20) {
    await repository.releaseStaleSending(MAX_ATTEMPTS);
    const rows = await repository.claimDueDeliveries(Math.min(Math.max(Number(limit) || 20, 1), 100), MAX_ATTEMPTS);
    for (const item of rows) {
      const endpoint = await repository.findActiveEndpoint(item.endpointId);
      if (!endpoint) continue;
      await this.deliver({ endpoint, eventName: item.eventName, payload: item.payload, deliveryId: item.id, attempts: item.attempts });
    }
    await repository.markExhaustedDead(MAX_ATTEMPTS);
    return rows.length;
  }
};