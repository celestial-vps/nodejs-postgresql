import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { officialMarketplaceAdapter } from './official-marketplace-adapter.js';
import { biteshipCourierAdapter } from './biteship-courier-adapter.js';

const adapterOperations = {
  marketplace: ['publishProduct', 'syncInventory', 'pullOrders', 'acknowledgeOrder'],
  courier: ['quote', 'createShipment', 'trackShipment', 'cancelShipment']
};
const retrySafeOperations = new Set(['syncInventory', 'pullOrders', 'acknowledgeOrder', 'quote', 'trackShipment', 'cancelShipment']);

export function createChannelAdapterService({ marketplaceAdapter = null, courierAdapter = null } = {}) {
  const adapters = { marketplace: marketplaceAdapter, courier: courierAdapter };

  async function invoke(channel, operation, input) {
    const adapter = adapters[channel];
    if (!adapter) {
      throw new AppError(503, 'INTEGRATION_NOT_CONFIGURED', `${channel} integration is not configured`);
    }
    if (!adapterOperations[channel].includes(operation) || typeof adapter[operation] !== 'function') {
      throw new AppError(501, 'INTEGRATION_OPERATION_UNSUPPORTED', `${channel} adapter does not support ${operation}`);
    }
    const settings = config[channel];
    const maxAttempts = retrySafeOperations.has(operation) ? settings.retryAttempts : 1;
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      let timeout;
      try {
        const timedOut = new Promise((_, reject) => {
          timeout = setTimeout(() => {
            controller.abort();
            const error = new AppError(504, 'INTEGRATION_TIMEOUT', `${channel} ${operation} timed out`);
            error.retryable = true;
            reject(error);
          }, settings.timeoutMs);
        });
        const result = await Promise.race([
          Promise.resolve().then(() => adapter[operation]({
            ...input, signal: controller.signal,
            ...(settings.apiVersion ? { apiVersion: settings.apiVersion } : {})
          })),
          timedOut
        ]);
        return result;
      } catch (error) {
        lastError = error;
        const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status ?? 0);
        const transient = error?.retryable === true || status === 429 || status >= 500 || status === 0;
        if (attempt >= maxAttempts || !transient) throw error;
        await new Promise((resolveDelay) => setTimeout(resolveDelay, Math.min(2000, 200 * (2 ** (attempt - 1)))));
      } finally {
        clearTimeout(timeout);
        controller.abort();
      }
    }
    throw lastError;
  }

  return {
    marketplace: Object.fromEntries(
      adapterOperations.marketplace.map((operation) => [operation, (input) => invoke('marketplace', operation, input)])
    ),
    courier: Object.fromEntries(
      adapterOperations.courier.map((operation) => [operation, (input) => invoke('courier', operation, input)])
    )
  };
}

async function loadAdapter(modulePath, exportName, operations) {
  const moduleUrl = pathToFileURL(resolve(modulePath)).href;
  const loadedModule = await import(moduleUrl);
  const adapter = loadedModule[exportName] ?? loadedModule.default;
  if (!adapter || operations.some((operation) => typeof adapter[operation] !== 'function')) {
    throw new Error(`${modulePath} must export an adapter implementing: ${operations.join(', ')}`);
  }
  return adapter;
}

export async function createConfiguredChannelAdapterService({
  marketplace = config.marketplace,
  courier = config.courier
} = {}) {
  const marketplaceAdapter = marketplace.enabled
    ? marketplace.provider === 'official'
      ? officialMarketplaceAdapter
      : await loadAdapter(marketplace.adapterModule, 'marketplaceAdapter', adapterOperations.marketplace)
    : null;
  const courierAdapter = courier.enabled
    ? courier.provider === 'biteship'
      ? biteshipCourierAdapter
      : await loadAdapter(courier.adapterModule, 'courierAdapter', adapterOperations.courier)
    : null;
  return createChannelAdapterService({ marketplaceAdapter, courierAdapter });
}

let configuredServicePromise;

function createLazyAdapter(channel) {
  return Object.fromEntries(adapterOperations[channel].map((operation) => [
    operation,
    async (input) => {
      if (!configuredServicePromise) {
        configuredServicePromise = createConfiguredChannelAdapterService();
      }
      const service = await configuredServicePromise;
      return service[channel][operation](input);
    }
  ]));
}

export const channelAdapterService = createChannelAdapterService({
  marketplaceAdapter: createLazyAdapter('marketplace'),
  courierAdapter: createLazyAdapter('courier')
});
