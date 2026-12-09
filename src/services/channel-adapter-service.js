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

export const channelAdapterService = createChannelAdapterService();
