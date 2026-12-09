import test from 'node:test';
import assert from 'node:assert/strict';
import { createErpService } from '../src/services/erp-service.js';

test('passes branch scope through to sales report retrieval', async () => {
  const branchIds = ['branch-1'];
  const repo = {
    async listSales(start, end, scopedBranchIds) {
      assert.equal(start.toISOString(), '2026-01-01T00:00:00.000Z');
      assert.equal(end.toISOString(), '2026-02-01T00:00:00.000Z');
      assert.deepEqual(scopedBranchIds, branchIds);
      return [{
        id: 'sale-1',
        createdAt: '2026-01-15T12:00:00.000Z',
        customerId: null,
        customer: null,
        total: '12.50',
        status: 'done'
      }];
    }
  };
  const service = createErpService({ repo });

  const report = await service.reportSales({
    from: '2026-01-01',
    to: '2026-01-31',
    branchIds
  });

  assert.equal(report.transactionCount, 1);
  assert.equal(report.totalRevenue, '12.50');
});
