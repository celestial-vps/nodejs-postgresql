import test from 'node:test';
import assert from 'node:assert/strict';
import { createChannelAdapterService } from '../src/services/channel-adapter-service.js';

test('keeps marketplace and courier operations disabled until adapters are configured', async () => {
  const service = createChannelAdapterService();

  await assert.rejects(service.marketplace.pullOrders({}), {
    code: 'INTEGRATION_NOT_CONFIGURED',
    status: 503
  });
  await assert.rejects(service.courier.quote({}), {
    code: 'INTEGRATION_NOT_CONFIGURED',
    status: 503
  });
});

test('dispatches the generic marketplace and courier contracts to injected adapters', async () => {
  const calls = [];
  const service = createChannelAdapterService({
    marketplaceAdapter: {
      async pullOrders(input) {
        calls.push(['marketplace', input]);
        return [{ externalId: 'order-1' }];
      }
    },
    courierAdapter: {
      async quote(input) {
        calls.push(['courier', input]);
        return [{ service: 'regular', amount: 12000 }];
      }
    }
  });

  assert.deepEqual(await service.marketplace.pullOrders({ since: '2026-01-01' }), [
    { externalId: 'order-1' }
  ]);
  assert.deepEqual(await service.courier.quote({ destination: 'branch-1' }), [
    { service: 'regular', amount: 12000 }
  ]);
  assert.deepEqual(calls, [
    ['marketplace', { since: '2026-01-01' }],
    ['courier', { destination: 'branch-1' }]
  ]);
});

test('reports unsupported operations instead of silently ignoring them', async () => {
  const service = createChannelAdapterService({ marketplaceAdapter: {} });

  await assert.rejects(service.marketplace.pullOrders({}), {
    code: 'INTEGRATION_OPERATION_UNSUPPORTED',
    status: 501
  });
});
