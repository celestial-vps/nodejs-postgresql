import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerAnalyticsService } from '../src/services/customer-analytics-service.js';

test('RFM analytics aggregates historical value and customer segments', async () => {
  let queryOptions;
  const service = createCustomerAnalyticsService({
    async query(sql, options) {
      queryOptions = options;
      if (sql.includes('GROUP BY segment')) {
        return [
          { segment: 'champions', customers: 1, lifetimeValue: '250.00' },
          { segment: 'at_risk', customers: 1, lifetimeValue: '50.00' }
        ];
      }
      return [
        { id: 'c1', segment: 'champions', lifetimeValue: '250.00', frequency: 8, recencyDays: 2, rfmScore: '555' },
        { id: 'c2', segment: 'at_risk', lifetimeValue: '50.00', frequency: 3, recencyDays: 90, rfmScore: '223' }
      ];
    }
  });

  const result = await service.getRfm({ asOf: '2026-12-09', page: 1, limit: 50 });
  assert.equal(queryOptions.replacements.asOf, '2026-12-09');
  assert.equal(queryOptions.replacements.limit, 50);
  assert.equal(queryOptions.replacements.offset, 0);
  assert.equal(result.customerCount, 2);
  assert.equal(result.lifetimeValueTotal, 300);
  assert.deepEqual(result.segments.champions, { customers: 1, lifetimeValue: 250 });
  assert.deepEqual(result.segments.at_risk, { customers: 1, lifetimeValue: 50 });
});
