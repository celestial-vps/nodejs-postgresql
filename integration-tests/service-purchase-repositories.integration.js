// Runs the service-order, product, production, public order tracking and purchase requisition repositories
// against the migrated schema, so wrong columns, aliases, includes or lock options fail here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  InventoryBalance, InventoryLocation, PosServiceInstructionTemplate, PosServiceTicket, PosServiceTicketStep, PurchaseRequisition,
  PurchaseRequisitionLine, PurchaseRfqQuote, RawMaterial, SalePublicTrackingLink
} from '../src/config/models.js';
import { PosServiceOrderRepository } from '../src/repositories/pos-service-order-repository.js';
import { ProductSqlRepository } from '../src/repositories/product-sql-repository.js';
import { ProductionRepository } from '../src/repositories/production-repository.js';
import { PublicOrderTrackingRepository } from '../src/repositories/public-order-tracking-repository.js';
import { PurchaseRequisitionRepository } from '../src/repositories/purchase-requisition-repository.js';
import { createBranch, createProduct, createSale, createUser, createVendor, createWarehouse, deleteFixtures } from './helpers.js';

const KEY = `IT-${randomUUID().slice(0, 8)}`;
let user; let branchId; let warehouseId; let location;
const created = { requisitions: [], materials: [], templates: [], tickets: [], sales: [] };

before(async () => {
  user = await createUser('admin');
  branchId = await createBranch();
  warehouseId = await createWarehouse(branchId);
  location = await InventoryLocation.create({ id: randomUUID(), warehouseId, code: KEY, name: 'IT Rak', locationType: 'storage' });
});
after(async () => {
  await PurchaseRfqQuote.destroy({ where: { requisitionId: created.requisitions } });
  await PurchaseRequisitionLine.destroy({ where: { requisitionId: created.requisitions } });
  await PurchaseRequisition.destroy({ where: { id: created.requisitions } });
  await RawMaterial.destroy({ where: { id: created.materials } });
  await PosServiceTicketStep.destroy({ where: { ticketId: created.tickets } });
  await PosServiceTicket.destroy({ where: { id: created.tickets } });
  await PosServiceInstructionTemplate.destroy({ where: { id: created.templates } });
  await SalePublicTrackingLink.destroy({ where: { saleId: created.sales } });
  await InventoryBalance.destroy({ where: { locationId: location.id } });
  await location.destroy();
  await sequelize.query('DELETE FROM inventory_warehouses WHERE id = :warehouseId', { replacements: { warehouseId } });
  await deleteFixtures();
  await sequelize.close();
});

test('service orders: stock reservation, locations, templates, tickets, steps and special orders', async () => {
  const repository = new PosServiceOrderRepository();
  const productId = await createProduct();
  const balance = await InventoryBalance.create({ itemType: 'product', productId, locationId: location.id, onHand: '5.000', reserved: '0.000' });
  assert.deepEqual(await repository.reserveStock({ balanceId: balance.id, quantity: '2.500' }), [[], { rowCount: 1 }]);
  await repository.releaseStock({ balanceId: balance.id, quantity: '1.000', consume: true });
  await balance.reload();
  assert.equal(balance.reserved, '1.500');
  assert.equal(balance.onHand, '4.000');
  assert.ok(balance.updatedAt instanceof Date);

  assert.deepEqual(await repository.assertLocationBranchAccess({ locationId: location.id }), [{ id: location.id, branchId }]);
  assert.deepEqual(await repository.createLayaway({ locationId: randomUUID() }), []);
  assert.deepEqual(await repository.assertActive(['products'], { id: productId }), [{ id: productId }]);

  const templateId = randomUUID();
  created.templates.push(templateId);
  await PosServiceInstructionTemplate.create({ id: templateId, code: KEY, name: 'IT Template', active: true, createdBy: user.id, updatedBy: user.id });
  const listed = (await repository.listInstructionTemplates()).find((row) => row.id === templateId);
  assert.deepEqual(listed.steps, []);
  const [renamed] = await repository.updateInstructionTemplateUpdatePosServiceInstructionTemplates({ templateId, code: null, name: 'IT Renamed', hasDescription: true, description: 'Desc', active: null, actorId: user.id });
  assert.deepEqual([renamed.code, renamed.name, renamed.description, renamed.active], [KEY, 'IT Renamed', 'Desc', true]);
  await sequelize.transaction(async (transaction) => {
    assert.deepEqual(await repository.statementPosServiceInstructionTemplates({ templateId }, transaction), [{ id: templateId }]);
  });

  assert.deepEqual(await repository.addTicketStep({ id: randomUUID(), ticketId: randomUUID(), componentName: 'X', workDescription: 'Y', scheduledDueAt: null }), []);
  assert.deepEqual(await repository.updateTicket({ ticketId: randomUUID(), status: null, hasDueDate: false, hasDelayReason: false, hasEstimatedCost: true, estimatedCost: 0, hasActualCost: false }), []);
  assert.deepEqual(await repository.updateTicketStep({ stepId: randomUUID(), status: 'completed' }), []);
  assert.deepEqual(await repository.updateSpecialOrder({ orderId: randomUUID(), status: null, hasNotes: true, notes: 'n', actorId: user.id }), []);
  assert.ok(Array.isArray(await repository.listSpecialOrders()));
});

test('product audit actor, production overlap and public order tracking', async () => {
  await sequelize.transaction(async (transaction) => {
    const [rows] = await new ProductSqlRepository().updateProduct({ actor: user.id }, transaction);
    assert.equal(rows.length, 1);
  });
  const production = new ProductionRepository();
  const window = { scheduledAt: '2026-12-10T09:00:00Z', duration: 60 };
  assert.equal(await production.statement({ ...window, operatorId: user.id, equipmentIds: [] }), null);
  assert.equal(await production.statement({ ...window, operatorId: null, equipmentIds: [randomUUID()] }), null);

  const tracking = new PublicOrderTrackingRepository();
  const saleId = await createSale(user.id);
  created.sales.push(saleId);
  const link = { saleId, tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() + 3600000), createdBy: user.id };
  assert.deepEqual(await tracking.createLink({ id: randomUUID(), ...link }), [[], { rowCount: 1 }]);
  await tracking.createLink({ id: randomUUID(), ...link, tokenHash: 'b'.repeat(64) });
  const links = await SalePublicTrackingLink.findAll({ where: { saleId }, raw: true });
  assert.equal(links.length, 1);
  assert.equal(links[0].tokenHash, 'b'.repeat(64));
  const [status] = await tracking.getStatus({ tokenHash: 'b'.repeat(64) });
  assert.equal(status.orderId, saleId);
  assert.ok(Array.isArray(await tracking.getQueueEstimate({ branchId })));
});

test('purchase requisitions: create, list with names, lock, review and quote upsert', async () => {
  const repository = new PurchaseRequisitionRepository();
  const id = randomUUID();
  created.requisitions.push(id);
  const [[row], meta] = await repository.createInsertPurchaseRequisitions({ id, reference: KEY, branchId, actorId: user.id, neededBy: '2026-12-31', purpose: 'IT' });
  assert.equal(meta.rowCount, 1);
  assert.equal(row.requested_by, user.id);
  assert.equal(row.status, 'pending');

  const materialId = randomUUID();
  created.materials.push(materialId);
  await RawMaterial.create({ id: materialId, sku: KEY, name: 'IT Bahan', unit: 'kg', category: 'IT', unitCost: 1000 });
  await repository.statement({ id: randomUUID(), requisitionId: id, rawMaterialId: materialId, quantity: 2, estimatedUnitCost: 1000, notes: null });
  const [line] = await repository.listPurchaseRequisitionLines({ ids: [id] });
  assert.equal(line.material_name, 'IT Bahan');
  assert.equal(line.requisition_id, id);

  const listed = (await repository.listPurchaseRequisitions()).find((r) => r.id === id);
  assert.equal(listed.requested_by_name, user.name);
  assert.equal(listed.reviewed_by_name, null);

  await sequelize.transaction(async (transaction) => {
    const [[locked], lockMeta] = await repository.reviewPurchaseRequisitions({ id }, transaction);
    assert.equal(locked.reference, KEY);
    assert.equal(lockMeta.rowCount, 1);
    const [[reviewed]] = await repository.reviewUpdatePurchaseRequisitions({ id, status: 'approved', reviewerId: user.id, note: 'ok' }, transaction);
    assert.equal(reviewed.status, 'approved');
    assert.equal(reviewed.review_note, 'ok');
  });

  const vendorId = await createVendor();
  const quote = { requisitionId: id, vendorId, quoteReference: 'Q-1', quotedAmount: 5000, validUntil: null, notes: null, attachmentUrl: null, actorId: user.id };
  const [[first]] = await repository.recordQuoteInsertPurchaseRfqQuotes({ id: randomUUID(), ...quote });
  const [[second]] = await repository.recordQuoteInsertPurchaseRfqQuotes({ id: randomUUID(), ...quote, quotedAmount: 4500 });
  assert.equal(second.id, first.id);
  assert.equal(Number(second.quoted_amount), 4500);
  const [listedQuote] = await repository.listPurchaseRfqQuotes({ ids: [id] });
  assert.match(listedQuote.vendor_name, /^IT Vendor/);
});
