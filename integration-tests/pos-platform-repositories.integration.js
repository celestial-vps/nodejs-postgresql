// Runs the platform-governance, POS operational controls, productivity, register and extended analytics
// repositories against the migrated schema, so wrong columns, aliases, includes or lock options fail here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  BranchFeatureFlag, CustomFieldDefinition, CustomFieldValue, PosBankStatementImport, PosRegister, PosRegisterUserPreference,
  PosShiftChecklistTemplate, PosTrainingCompletion, PosTrainingPermissionGate
} from '../src/config/models.js';
import { PlatformGovernanceRepository } from '../src/repositories/platform-governance-repository.js';
import { PosExtendedRepository } from '../src/repositories/pos-extended-repository.js';
import { PosOperationalControlsRepository } from '../src/repositories/pos-operational-controls-repository.js';
import { PosProductivityRepository } from '../src/repositories/pos-productivity-repository.js';
import { PosRegisterRepository } from '../src/repositories/pos-register-repository.js';
import { createBranch, createProduct, createUser, createWarehouse, deleteFixtures, grantBranch } from './helpers.js';

const KEY = `IT-${randomUUID().slice(0, 8)}`;
let user; let branchId; let warehouseId;
const created = { registers: [], templates: [], fields: [], imports: [] };

const cleanup = async () => {
  await PosRegisterUserPreference.destroy({ where: { registerId: created.registers } });
  await PosRegister.destroy({ where: { id: created.registers } });
  await PosShiftChecklistTemplate.destroy({ where: { id: created.templates } });
  await CustomFieldValue.destroy({ where: { fieldId: created.fields } });
  await CustomFieldDefinition.destroy({ where: { id: created.fields } });
  await PosBankStatementImport.destroy({ where: { id: created.imports } });
  await PosTrainingCompletion.destroy({ where: { trainingKey: KEY } });
  await PosTrainingPermissionGate.destroy({ where: { permissionKey: KEY } });
  if (branchId) await BranchFeatureFlag.destroy({ where: { branchId } });
  if (warehouseId) await sequelize.query('DELETE FROM inventory_warehouses WHERE id = :warehouseId', { replacements: { warehouseId } });
  await deleteFixtures();
};

before(async () => {
  user = await createUser('admin');
  branchId = await createBranch();
  warehouseId = await createWarehouse(branchId);
});
after(async () => { await cleanup(); await sequelize.close(); });

test('platform governance: feature flags, custom fields and record lookups', async () => {
  const repository = new PlatformGovernanceRepository();
  const flag = { branchId, featureKey: 'it.flag', enabled: true, rolloutPercent: 50, notes: null, userId: user.id };
  const [first] = await repository.setFeatureFlag({ id: randomUUID(), ...flag });
  const [second] = await repository.setFeatureFlag({ id: randomUUID(), ...flag, rolloutPercent: 75 });
  assert.equal(second.id, first.id);
  assert.equal(second.rolloutPercent, 75);
  const [listed] = await repository.listFeatureFlags({ branchId });
  assert.match(listed.branchCode, /^IT-/);
  assert.ok((await repository.listFeatureFlags({ branchId: null })).length >= 1);
  assert.deepEqual(await repository.evaluateFeatureFlag({ userId: user.id, branchId, featureKey: 'it.flag' }), []);
  await grantBranch(user.id, branchId);
  assert.deepEqual(await repository.evaluateFeatureFlag({ userId: user.id, branchId, featureKey: 'it.flag' }), [{ enabled: true, rolloutPercent: 75 }]);

  const fieldId = randomUUID();
  created.fields.push(fieldId);
  await repository.createCustomField({ id: fieldId, entityType: 'product', fieldKey: `it_${KEY.slice(3)}`, label: 'IT Field', fieldType: 'text', required: false, options: '[]', userId: user.id });
  assert.ok((await repository.listCustomFields({ entityType: 'product' })).some((row) => row.id === fieldId));
  assert.ok((await repository.listCustomFields({ entityType: null })).length >= 1);
  const productId = await createProduct();
  const before = (await repository.getCustomValues({ entityType: 'product', recordId: productId })).find((row) => row.label === 'IT Field');
  assert.equal(before.value, null);
  await repository.statement({ fieldId, recordId: productId, value: '"merah"', userId: user.id });
  assert.deepEqual(await repository.statement({ fieldId, recordId: productId, value: '"biru"', userId: user.id }), [[], { rowCount: 1 }]);
  const afterValue = (await repository.getCustomValues({ entityType: 'product', recordId: productId })).find((row) => row.label === 'IT Field');
  assert.equal(afterValue.value, 'biru');
  assert.deepEqual(await repository.getCustomValues2(['products'], { recordId: productId }), [{ id: productId }]);
  await sequelize.transaction(async (transaction) => {
    assert.deepEqual(await repository.setCustomValues2(['products'], { recordId: productId }, transaction), [{ id: productId }]);
  });
  assert.ok((await repository.files()).length > 0);
});

test('POS operational controls: reference matching, funds, handoffs, statements and pickup slots', async () => {
  const repository = new PosOperationalControlsRepository();
  await sequelize.transaction(async (transaction) => {
    assert.deepEqual(await repository.statementSales({ reference: 'IT-NO-REF' }, transaction), []);
    assert.deepEqual(await repository.statementAccountingOpenItems({ reference: 'IT-NO-REF' }, transaction), []);
  });
  assert.deepEqual(await repository.statementSaleReturns({ reference: randomUUID() }), []);
  for (const branchIds of [null, [branchId], `{${branchId}}`]) {
    assert.ok(Array.isArray(await repository.listCashFunds({ branchIds })));
    assert.ok(Array.isArray(await repository.listCashHandoffs({ status: 'all', branchIds, limit: 5 })));
  }
  assert.ok(Array.isArray(await repository.listCashHandoffs({ status: 'pending', branchIds: null, limit: 5 })));

  const statement = { accountLabel: 'IT Bank', statementReference: KEY, statementHash: 'a'.repeat(64), rowCount: 1, actorId: user.id };
  const id = randomUUID();
  created.imports.push(id);
  assert.deepEqual(await repository.importBankStatement({ id, ...statement }), [{ id }]);
  assert.deepEqual(await repository.importBankStatement({ id: randomUUID(), ...statement }), []);

  const [slot] = await repository.createPickupSlotInsertFulfillmentPickupSlots({
    id: randomUUID(), warehouseId, startsAt: '2026-12-10T09:00:00Z', endsAt: '2026-12-10T10:00:00Z', capacity: 3, actorId: user.id
  });
  try {
    const slots = await repository.listPickupSlotsFulfillmentPickupSlots({ warehouseId, from: '2026-12-01T00:00:00Z', to: null });
    assert.deepEqual(slots.map(({ id: slotId, bookedCount, availableCapacity }) => ({ slotId, bookedCount, availableCapacity })),
      [{ slotId: slot.id, bookedCount: 0, availableCapacity: 3 }]);
  } finally {
    await sequelize.query('DELETE FROM fulfillment_pickup_slots WHERE id = :id', { replacements: { id: slot.id } });
  }
});

test('POS productivity: rules, review tasks, templates, audits, checklists and training gates', async () => {
  const repository = new PosProductivityRepository();
  for (const scope of [{ branchId: null, branchIds: null }, { branchId, branchIds: [branchId] }]) {
    assert.ok(Array.isArray(await repository.listCommissionRules(scope)));
    assert.ok(Array.isArray(await repository.listProcedureTemplates({ ...scope, limit: 5 })));
    assert.ok(Array.isArray(await repository.listShiftChecklistTemplates({ ...scope, phase: null, limit: 5 })));
    assert.ok(Array.isArray(await repository.listShiftChecklistTemplates({ ...scope, phase: 'opening', limit: 5 })));
  }
  assert.deepEqual(await repository.calculateCommissionPosCommissionRules({ branchId, saleDate: '2026-12-01T10:00:00Z' }), []);
  assert.deepEqual(await repository.statementUsers({ userIds: [user.id] }), [{ id: user.id }]);
  await sequelize.transaction(async (transaction) => {
    assert.deepEqual(await repository.calculateCommissionSales({ saleId: randomUUID() }, transaction), []);
    assert.deepEqual(await repository.completeShiftChecklist({ shiftId: randomUUID() }, transaction), []);
    assert.deepEqual(await repository.statementPosShiftChecklistTemplates3({ templateId: randomUUID(), branchId }, transaction), []);
  });
  assert.deepEqual(await repository.decideReviewTask({ id: randomUUID(), status: 'approved', decisionNote: null, actorId: user.id, branchIds: [branchId] }), []);
  assert.deepEqual(await repository.reviewCheckoutAudit({ id: randomUUID(), status: 'passed', checklist: '[]', findings: null, actorId: user.id, branchIds: null }), []);
  assert.deepEqual(await repository.sampleCheckoutAudits({ branchId, from: '2026-01-01T00:00:00Z', to: '2027-01-01T00:00:00Z', samplingRate: 1, limit: 5 }), []);

  const templateId = randomUUID();
  created.templates.push(templateId);
  await PosShiftChecklistTemplate.create({ id: templateId, branchId, phase: 'opening', code: KEY, title: 'IT', version: 1, items: [{ key: 'drawer', label: 'Count drawer', required: true }], active: true, createdBy: user.id });
  assert.deepEqual(await repository.statementPosShiftChecklistTemplates2({ phase: 'opening', code: KEY.toLowerCase(), branchId }), [{ id: templateId }]);
  const [retired] = await repository.deactivateShiftChecklistTemplate({ id: templateId, branchIds: [branchId] });
  assert.equal(retired.active, false);
  assert.ok(retired.effectiveTo instanceof Date);

  await PosTrainingPermissionGate.create({ permissionKey: KEY, trainingKey: KEY, title: 'IT training', active: true, createdBy: user.id });
  assert.deepEqual(await repository.assertPermissionTrained({ userId: user.id, permissionKey: KEY }), [{ trainingKey: KEY, title: 'IT training', completed: false }]);
  const completion = { userId: user.id, trainingKey: KEY, actorId: user.id, expiresAt: null, note: 'IT' };
  const [first] = await repository.recordTrainingCompletion({ id: randomUUID(), ...completion });
  const [second] = await repository.recordTrainingCompletion({ id: randomUUID(), ...completion, note: 'again' });
  assert.equal(second.id, first.id);
  assert.equal(second.note, 'again');
  assert.equal((await repository.assertPermissionTrained({ userId: user.id, permissionKey: KEY }))[0].completed, true);
  assert.deepEqual(await repository.recordAuditEvent({ id: randomUUID(), actorId: user.id, action: 'read', endpoint: '/it-audit', statusCode: 200, ipAddress: '127.0.0.1' }), [[], { rowCount: 1 }]);
  await sequelize.query("DELETE FROM pos_productivity_audit_events WHERE endpoint = '/it-audit'");
});

test('POS register: register lookup, preferences, reference checks and listing', async () => {
  const repository = new PosRegisterRepository();
  const registerId = randomUUID();
  created.registers.push(registerId);
  const [register] = await repository.createRegister({ id: registerId, branchId, code: KEY, name: 'IT Register', metadata: '{"printer":"none"}', actorId: user.id });
  assert.deepEqual(register.metadata, { printer: 'none' });
  const [found] = await repository.getRegister({ registerId });
  assert.equal(found.branchActive, true);
  assert.deepEqual(await repository.updatePeripherals({ registerId, metadata: '{"printer":"usb"}', actorId: user.id }), [[], { rowCount: 1 }]);
  const [prefs] = await repository.updatePreferences({ registerId, userId: user.id, preferences: '{"compactMode":true}' });
  assert.deepEqual(prefs.preferences, { compactMode: true });
  const [again] = await repository.updatePreferences({ registerId, userId: user.id, preferences: '{"compactMode":false}' });
  assert.deepEqual(again.preferences, { compactMode: false });
  const productId = await createProduct();
  assert.deepEqual(await repository.assertReferencesExist(['products'], { ids: [productId] }), [{ id: productId }]);
  const listed = await repository.listRegisters([''], { isAdmin: true });
  assert.ok(listed.some((row) => row.id === registerId));
});

test('POS extended analytics reports run against the schema', async () => {
  const repository = new PosExtendedRepository();
  const range = { start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z', warehouseId: null, cashierId: null };
  for (const method of ['getAnalyticsSales', 'getAnalyticsSaleItems', 'getAnalyticsSales2', 'getAnalyticsRequest', 'getProfitabilityAnalyticsSaleItems',
    'getProfitabilityAnalyticsSaleItems2', 'getProfitabilityAnalyticsSales', 'getProfitabilityAnalyticsSaleReturns',
    'getProfitabilityAnalyticsSaleExchanges', 'getProfitabilityAnalyticsCashierShifts']) {
    assert.ok(Array.isArray(await repository[method](range)), method);
  }
  const [cash] = await repository.statementJsonbArrayElements({ shiftId: randomUUID() });
  assert.equal(cash.total, '0.00');
});
