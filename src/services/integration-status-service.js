import { config } from '../config/env.js';
import { IntegrationStatusRepository } from '../repositories/integration-status-repository.js';
/** Webhook volume counts as abnormal above 20 deliveries an hour and three times the 7-day hourly average. */
const MIN_ANOMALY_VOLUME = 20;
const ANOMALY_FACTOR = 3;
const adapterSettings = ({ enabled, provider, apiVersion, timeoutMs, retryAttempts }) =>
  ({ enabled, provider, apiVersion: apiVersion || null, timeoutMs, retryAttempts });
export function createIntegrationStatusService(repository = new IntegrationStatusRepository(), settings = config) {
  return {
    async getStatus() {
      const counters = await repository.counters();
      return {
        ...counters,
        webhookVolumeAnomaly: Number(counters.webhookDeliveriesLastHour) > Math.max(MIN_ANOMALY_VOLUME, Number(counters.webhookHourlyAverage) * ANOMALY_FACTOR),
        marketplaceAdapterConfigured: Boolean(settings.marketplace.enabled
          && (settings.marketplace.provider === 'official' || settings.marketplace.adapterModule)),
        marketplace: adapterSettings(settings.marketplace),
        courier: adapterSettings(settings.courier)
      };
    }
  };
}
export const integrationStatusService = createIntegrationStatusService();
