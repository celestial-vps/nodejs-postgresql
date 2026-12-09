import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const adapterOperations = {
  marketplace: ['publishProduct', 'syncInventory', 'pullOrders', 'acknowledgeOrder'],
  courier: ['quote', 'createShipment', 'trackShipment', 'cancelShipment']
};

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
    return adapter[operation](input);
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
    ? await loadAdapter(marketplace.adapterModule, 'marketplaceAdapter', adapterOperations.marketplace)
    : null;
  const courierAdapter = courier.enabled
    ? await loadAdapter(courier.adapterModule, 'courierAdapter', adapterOperations.courier)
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
