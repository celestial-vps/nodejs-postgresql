import { Op, fn } from 'sequelize';
import {
  IntegrationApiKey, IntegrationWebhookDelivery, IntegrationWebhookEndpoint, MarketplaceImportedOrder, MarketplaceSyncJob
} from '../config/models.js';

const HOUR_MS = 60 * 60 * 1000;
const AVERAGE_WINDOW_HOURS = 7 * 24;

/** Counters for the integration health page, one model count per figure. */
export class IntegrationStatusRepository {
  async counters() {
    const now = new Date();
    // The average covers the 168 whole hours before the current hour, empty hours included.
    const currentHour = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
    const windowStart = new Date(currentHour.getTime() - AVERAGE_WINDOW_HOURS * HOUR_MS);
    const [
      activeApiKeys, activeWebhooks, pendingDeliveries, scheduledMarketplaceImports, failedMarketplaceImports,
      marketplaceOrdersAwaitingReview, webhookDeliveriesLastHour, deliveriesInWindow
    ] = await Promise.all([
      IntegrationApiKey.count({
        where: { revokedAt: null, [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: fn('now') } }] }
      }),
      IntegrationWebhookEndpoint.count({ where: { active: true } }),
      IntegrationWebhookDelivery.count({ where: { status: ['failed', 'pending'] } }),
      MarketplaceSyncJob.count(),
      MarketplaceSyncJob.count({ where: { status: 'failed' } }),
      MarketplaceImportedOrder.count({ where: { localSaleId: null } }),
      IntegrationWebhookDelivery.count({ where: { createdAt: { [Op.gte]: new Date(now.getTime() - HOUR_MS) } } }),
      IntegrationWebhookDelivery.count({ where: { createdAt: { [Op.gte]: windowStart, [Op.lt]: currentHour } } })
    ]);
    return {
      activeApiKeys,
      activeWebhooks,
      pendingDeliveries,
      scheduledMarketplaceImports,
      failedMarketplaceImports,
      marketplaceOrdersAwaitingReview,
      webhookDeliveriesLastHour,
      webhookHourlyAverage: (deliveriesInWindow / AVERAGE_WINDOW_HOURS).toFixed(2)
    };
  }
}
