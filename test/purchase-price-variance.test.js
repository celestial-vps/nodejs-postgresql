import assert from 'node:assert/strict';
import test from 'node:test';
import { createInventoryWorkflowService } from '../src/services/inventory-workflow-service.js';

test('purchase price variance report compares PO price to invoice base cost, excluding landed cost', async () => {
  const queries = [];
  const responses = [
    [{
      receiptId: 'receipt-1',
      purchaseOrderId: 'po-1',
      receivedDate: '2026-12-01',
      invoiceNumber: 'INV-1',
      vendorId: 'vendor-1',
      vendorName: 'Supplier',
      receiptLineId: 'line-1',
      purchaseOrderLineId: 'po-line-1',
      sku: 'RM-1',
      itemName: 'Raw material',
      quantity: '2.000',
      purchaseOrderUnitCost: '100.00',
      invoiceUnitCost: '110.00',
      varianceAmount: '20.00',
      variancePercent: '10.00'
    }],
    [{
      lineCount: 1,
      receivedQuantity: '2.000',
      purchaseOrderTotal: '200.00',
      invoiceTotal: '220.00',
      varianceTotal: '20.00'
    }]
  ];
  const service = createInventoryWorkflowService({
    db: {
      query: async (sql, options) => {
        queries.push({ sql, options });
        return responses.shift();
      }
    }
  });

  const report = await service.getPurchasePriceVariance({
    from: '2026-12-01',
    to: '2026-12-31',
    vendorId: null,
    page: 1,
    limit: 50
  });

  assert.equal(queries.length, 2);
  assert.equal(report.summary.varianceTotal, 20);
  assert.equal(report.data[0].varianceAmount, 20);
  assert.equal(report.data[0].invoiceUnitCost, 110);
  assert.equal(report.pagination.total, 1);
});
