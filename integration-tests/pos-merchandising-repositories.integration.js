// Runs the POS merchandising repository (raw SQL rewritten as model calls) against the migrated schema.
// Blocked checkout events and status history are immutable (triggers), so everything runs in one transaction that is
// rolled back; the test database keeps no fixtures besides the actor user, which deleteFixtures removes.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { InventoryWarehouse, Product, StoreBranch } from '../src/config/models.js';
import { PosMerchandisingRepository } from '../src/repositories/pos-merchandising-repository.js';
import { createUser, deleteFixtures } from './helpers.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
/** Runs the work in a transaction that is always rolled back. */
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });
const fixtureCode = () => `IT-${randomUUID().slice(0, 8)}`;
const product = (transaction, salePrice = 100) => Product.create({
  name: `IT Produk ${randomUUID().slice(0, 6)}`, sku: fixtureCode(), category: 'Umum', salePrice, costPrice: 50, unit: 'pcs'
}, { transaction });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('POS merchandising repository: upserts, catalog, holds, substitutes and blocked checkouts', async () => {
  const repository = new PosMerchandisingRepository();
  const actor = await createUser('admin', { name: 'IT Kasir Merch' });
  await inRolledBackTransaction(async (t) => {
    const branch = await StoreBranch.create({ code: fixtureCode(), name: 'IT Cabang Merch' }, { transaction: t });
    const branchId = branch.id;
    const warehouse = await InventoryWarehouse.create({ code: fixtureCode(), name: 'IT Gudang Merch', branchId }, { transaction: t });
    const [main, alternative] = [await product(t, 100), await product(t)];
    const [productId, substituteId, sku] = [main.id, alternative.id, main.sku];

    await repository.setMarkdownPolicy({ branchId, maxMarkdownPercent: 30, minimumMarginPercent: 5, approvalThresholdPercent: 10, actorId: actor.id }, t);
    const [policy] = await repository.setMarkdownPolicy({ branchId, maxMarkdownPercent: 40, minimumMarginPercent: 5, approvalThresholdPercent: 10, actorId: actor.id }, t);
    assert.deepEqual([policy.branchId, policy.maxMarkdownPercent], [branchId, '40.00']);

    await repository.lockBranchProduct({ branchId, productId }, t);
    await repository.discountPercentInsertPosBranchProductStatus({ branchId, productId, status: 'hold', markdownPrice: null, note: 'awal', actorId: actor.id }, t);
    assert.deepEqual(await repository.discountPercentInsertPosBranchProductStatus({ branchId, productId, status: 'clearance', markdownPrice: 80, note: 'obral', actorId: actor.id }, t), [[], { rowCount: 1 }]);
    assert.deepEqual(await repository.discountPercentPosBranchProductStatus({ branchId, productId }, t), [{ status: 'clearance', markdownPrice: '80.00' }]);

    await repository.setDisplayStock({ branchId, productId, stockType: 'display', quantity: 2, note: null, actorId: actor.id }, t);
    await repository.setDisplayStock({ branchId, productId, stockType: 'demo', quantity: 1, note: 'demo', actorId: actor.id }, t);
    const [display] = await repository.setDisplayStock({ branchId, productId, stockType: 'display', quantity: 5, note: 'etalase', actorId: actor.id }, t);
    assert.deepEqual([display.stockType, display.quantity, display.note], ['display', '5.000', 'etalase']);
    assert.deepEqual((await repository.listDisplayStock({ branchId }, t)).map((row) => [row.sku, row.stockType, row.quantity]),
      [[sku, 'demo', '1.000'], [sku, 'display', '5.000']]);

    await repository.setReadiness({ branchId, productId, checklist: '{"images":false}', actorId: actor.id }, t);
    const [readiness] = await repository.setReadiness({ branchId, productId, checklist: '{"images":true}', actorId: actor.id }, t);
    assert.deepEqual(readiness.checklist, { images: true });

    const [listed] = await repository.listBranchProducts({ branchId, search: sku, pattern: `%${sku}%` }, t);
    assert.deepEqual([listed.productId, listed.status, listed.markdownPrice, listed.note, listed.displayQuantity, listed.readiness],
      [productId, 'clearance', '80.00', 'obral', '5.000', { images: true }]);
    const [other] = await repository.listBranchProducts({ branchId, search: alternative.sku, pattern: `%${alternative.sku}%` }, t);
    assert.deepEqual([other.status, other.readiness, other.displayQuantity], ['sellable', {}, null], 'no branch rows means sellable');

    const [substitute] = await repository.createSubstitute({ id: randomUUID(), branchId, productId, substituteProductId: substituteId, reason: 'pertama', actorId: actor.id }, t);
    await repository.deactivateSubstituteUpdatePosProductSubstitutes({ substituteId: substitute.id }, t);
    const [again] = await repository.createSubstitute({ id: randomUUID(), branchId, productId, substituteProductId: substituteId, reason: 'kedua', actorId: actor.id }, t);
    assert.deepEqual([again.id, again.reason, again.active], [substitute.id, 'kedua', true], 'the same pair is re-activated');
    const [substituteRow] = await repository.listSubstitutes({ branchId, productId }, t);
    assert.deepEqual([substituteRow.productSku, substituteRow.substituteSku], [sku, alternative.sku]);

    const layoutId = randomUUID();
    await repository.statementInsertPosShelfLayouts({ id: layoutId, branchId, name: 'Rak A', zone: 'Depan', placements: '[{"productId":"x"}]', actorId: actor.id }, t);
    const [layout] = await repository.statementInsertPosShelfLayouts({ id: layoutId, branchId, name: 'Rak B', zone: 'Depan', placements: '[]', actorId: actor.id }, t);
    assert.deepEqual([layout.id, layout.name, layout.placements], [layoutId, 'Rak B', []]);
    const [inspection] = await repository.createShelfInspection({ id: randomUUID(), layoutId, checklist: '[{"ok":true}]', notes: null, actorId: actor.id }, t);
    assert.deepEqual([inspection.layoutId, inspection.checklist], [layoutId, [{ ok: true }]]);

    let [preview] = await repository.previewCatalog({ branchId, search: sku, pattern: `%${sku}%` }, t);
    assert.deepEqual([preview.status, preview.sellPrice, preview.regularPrice, preview.hasSubstitutes, preview.displayQuantity],
      ['clearance', '80.00', '100.00', true, '5.000']);
    const [hold] = await repository.statementInsertPosQualityHolds({ id: randomUUID(), branchId, productId, warehouseId: warehouse.id, itemCondition: 'damage', quantity: 1, reason: 'rusak', expiresAt: null, actorId: actor.id }, t);
    await repository.statementUpdatePosQualityHolds({ holdId: hold.id, status: 'approved', decisionNote: 'ok', actorId: actor.id }, t);
    [preview] = await repository.previewCatalog({ branchId, search: sku, pattern: `%${sku}%` }, t);
    assert.equal(preview.status, 'hold', 'an approved quality hold wins over the branch status');
    const checkout = await repository.statementPosQualityHolds({ branchId, productIds: [productId, substituteId] }, t);
    assert.deepEqual(checkout.map((row) => [row.productId, row.status, row.qualityHeld]).sort(),
      [[productId, 'clearance', true], [substituteId, null, false]].sort());
    assert.equal((await repository.listQualityHolds({ branchId }, t))[0].sku, sku);

    assert.deepEqual(await repository.assertCheckoutProducts({ warehouseId: warehouse.id }, t), [{ branchId }]);
    await repository.statementInsertPosBlockedCheckoutEvents({ id: randomUUID(), attemptId: randomUUID(), branchId, productId, attemptedBy: actor.id, quantity: 2, channel: 'in_store', reason: 'quality_hold' }, t);
    const [event] = await repository.statement({ branchId, branchIds: [branchId], from: '2000-01-01', to: '2999-12-31', limit: 10, offset: 0 }, t);
    assert.deepEqual([event.branchCode, event.sku, event.attemptedByName, event.quantity], [branch.code, sku, 'IT Kasir Merch', 2]);
    assert.deepEqual(await repository.statement({ branchId, from: '2000-01-01', to: '2000-01-02', limit: 10, offset: 0 }, t), []);
  });
});
