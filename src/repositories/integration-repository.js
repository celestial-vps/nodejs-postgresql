import { literal, Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { IntegrationApiKey, IntegrationWebhookDelivery, IntegrationWebhookEndpoint } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const NOW = literal('now()');
/** Data access for API keys, webhook endpoints and webhook deliveries. */
export class IntegrationRepository {
  async createApiKey(values) {
    return plain(await IntegrationApiKey.create(values));
  }
  async listApiKeys() {
    const rows = await IntegrationApiKey.findAll({ attributes: { exclude: ['secretHash'] }, order: [['createdAt', 'DESC']] });
    return rows.map(plain);
  }
  /** Returns false when the key is unknown or already revoked. */
  async revokeApiKey(id) {
    const [count] = await IntegrationApiKey.update({ revokedAt: NOW }, { where: { id, revokedAt: null } });
    return count > 0;
  }
  /** An unrevoked, unexpired key by the hash of its secret. */
  findUsableApiKey(secretHash) {
    return IntegrationApiKey.findOne({
      attributes: ['id', 'scopes', 'rateLimitPerMinute', 'expiresAt'],
      where: { secretHash, revokedAt: null, [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: NOW } }] }
    }).then(plain);
  }
  touchApiKey(id) {
    return IntegrationApiKey.update({ lastUsedAt: NOW }, { where: { id }, silent: true });
  }

  async createWebhook(values) {
    return plain(await IntegrationWebhookEndpoint.create(values));
  }
  /** Secrets are never listed. */
  async listWebhooks() {
    const rows = await IntegrationWebhookEndpoint.findAll({ attributes: ['id', 'name', 'url', 'events', 'active', 'createdAt'], order: [['createdAt', 'DESC']] });
    return rows.map(plain);
  }
  async updateWebhook(id, changes) {
    const [count] = await IntegrationWebhookEndpoint.update(changes, { where: { id } });
    return count > 0;
  }
  /** Active endpoints subscribed to the event, optionally one endpoint only. */
  async findSubscribedEndpoints(eventName, endpointId = null) {
    const rows = await IntegrationWebhookEndpoint.findAll({
      attributes: ['id', 'url', 'secret'],
      where: { active: true, events: { [Op.contains]: [eventName] }, ...(endpointId ? { id: endpointId } : {}) }
    });
    return rows.map(plain);
  }
  findActiveEndpoint(id) {
    return IntegrationWebhookEndpoint.findOne({ attributes: ['id', 'url', 'secret'], where: { id, active: true } }).then(plain);
  }

  async listDeliveries(limit) {
    const rows = await IntegrationWebhookDelivery.findAll({
      attributes: { exclude: ['payload', 'updatedAt'] },
      include: [{ model: IntegrationWebhookEndpoint, as: 'endpoint', attributes: ['name'] }],
      order: [['createdAt', 'DESC']],
      limit
    });
    return rows.map(plain);
  }
  async createDelivery(values) {
    return plain(await IntegrationWebhookDelivery.create(values));
  }
  updateDelivery(id, values) {
    return IntegrationWebhookDelivery.update(values, { where: { id } });
  }
  findDeliveryWithEndpoint(id) {
    return IntegrationWebhookDelivery.findByPk(id, {
      include: [{ model: IntegrationWebhookEndpoint, as: 'endpoint', attributes: ['url', 'secret', 'active'], required: true }]
    }).then(plain);
  }
  /** Deliveries stuck in "sending" (worker crashed) become retryable again. */
  releaseStaleSending(maxAttempts) {
    return IntegrationWebhookDelivery.update(
      { status: 'failed', nextAttemptAt: NOW },
      { where: { status: 'sending', updatedAt: { [Op.lt]: literal("now() - interval '2 minutes'") }, attempts: { [Op.lt]: maxAttempts } } }
    );
  }
  /**
   * Claims due deliveries for this worker. Kept as SQL: FOR UPDATE ... SKIP LOCKED inside an UPDATE lets
   * several workers run concurrently without delivering the same item twice.
   */
  async claimDueDeliveries(limit, maxAttempts) {
    const [rows] = await sequelize.query(`WITH due AS (
        SELECT d.id FROM integration_webhook_deliveries d
        JOIN integration_webhook_endpoints e ON e.id=d.endpoint_id AND e.active=true
        WHERE d.status IN ('pending','failed') AND d.attempts < :maxAttempts AND d.next_attempt_at <= now()
        ORDER BY d.next_attempt_at,d.created_at LIMIT :limit FOR UPDATE OF d SKIP LOCKED
      ) UPDATE integration_webhook_deliveries d SET status='sending',updated_at=now()
        FROM due WHERE d.id=due.id
        RETURNING d.id,d.endpoint_id AS "endpointId",d.event_name AS "eventName",d.payload,d.attempts`,
    { replacements: { limit, maxAttempts } });
    return rows;
  }
  markExhaustedDead(maxAttempts) {
    return IntegrationWebhookDelivery.update(
      { status: 'dead' }, { where: { status: { [Op.in]: ['pending', 'failed'] }, attempts: { [Op.gte]: maxAttempts } } }
    );
  }
}
