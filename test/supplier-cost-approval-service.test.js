import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupplierCostApprovalService } from '../src/services/supplier-cost-approval-service.js';
import { createRawMaterialService } from '../src/services/raw-material-service.js';

function harness({ currentCost = 100, pendingRequest = null, request = null } = {}) {
  const material = {
    id: 'material-1',
    unitCost: currentCost,
    preferredVendorId: 'vendor-1',
    update: async (values) => Object.assign(material, values)
  };
  const calls = [];
  const service = createSupplierCostApprovalService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    rawMaterialModel: { findByPk: async () => material },
    vendorModel: {},
    requestModel: {
      findOne: async () => pendingRequest,
      findByPk: async () => request,
      create: async (values) => {
        calls.push(values);
        return values;
      }
    }
  });
  return { service, material, calls };
}

test('significant supplier cost changes create a pending request without changing current cost', async () => {
  const { service, material, calls } = harness();
  const result = await service.request('material-1', {
    proposedUnitCost: 120,
    reason: 'Supplier annual price adjustment'
  }, 'requester-1');

  assert.equal(result.status, 'pending');
  assert.equal(result.currentUnitCost, 100);
  assert.equal(result.proposedUnitCost, 120);
  assert.equal(material.unitCost, 100);
  assert.equal(calls.length, 1);
});

test('sub-threshold changes cannot use the approval workflow', async () => {
  const { service, calls } = harness();
  await assert.rejects(service.request('material-1', {
    proposedUnitCost: 109,
    reason: 'Small supplier adjustment'
  }, 'requester-1'), { code: 'COST_CHANGE_NOT_SIGNIFICANT' });
  assert.equal(calls.length, 0);
});

test('raw material updates block significant price changes from bypassing approval', async () => {
  let updateCalled = false;
  const service = createRawMaterialService({
    rawMaterialRepository: {
      findById: async () => ({ id: 'material-1', unitCost: '100.00' }),
      update: async () => { updateCalled = true; return { id: 'material-1' }; }
    },
    db: {},
    inventory: {}
  });

  await assert.rejects(service.update('material-1', { unitCost: '110.00' }), {
    code: 'COST_APPROVAL_REQUIRED'
  });
  assert.equal(updateCalled, false);
});

test('approving a request applies its price only after a different admin reviews it', async () => {
  const request = {
    id: 'request-1',
    rawMaterialId: 'material-1',
    vendorId: 'vendor-1',
    currentUnitCost: 100,
    proposedUnitCost: 120,
    requestedBy: 'requester-1',
    status: 'pending',
    update: async (values) => Object.assign(request, values)
  };
  const { service, material } = harness({ request });

  await assert.rejects(service.review('request-1', { decision: 'approved' }, 'requester-1'), {
    code: 'SELF_APPROVAL_NOT_ALLOWED'
  });
  assert.equal(material.unitCost, 100);

  await service.review('request-1', { decision: 'approved' }, 'reviewer-1');
  assert.equal(material.unitCost, 120);
  assert.equal(request.status, 'approved');
  assert.equal(request.reviewedBy, 'reviewer-1');
});
