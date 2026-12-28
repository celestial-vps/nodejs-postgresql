import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { inventoryService } from '../src/services/inventory-service.js';
import { createBranch, createProduct, createUser, createWarehouse, deleteFixtures } from './helpers.js';

// Many cashiers selling the same product at the same instant. Each checkout reserves stock inside its own
// transaction, exactly as sale-service does, so the row locks on the balance decide who wins.
const CASHIERS = 50;
let cashier;
let warehouseId;
let locationId;
const productIds = [];

before(async () => {
  cashier = await createUser('admin');
  warehouseId = await createWarehouse(await createBranch());
  locationId = randomUUID();
  await sequelize.query(`INSERT INTO inventory_locations (id, warehouse_id, code, name, active, created_at, updated_at)
    VALUES (:locationId, :warehouseId, :code, 'IT Lokasi Race', true, now(), now())`,
  { replacements: { locationId, warehouseId, code: `IT-${locationId.slice(0, 8)}` } });
});

after(async () => {
  if (productIds.length) {
    const replacements = { productIds, locationId };
    await sequelize.query('DELETE FROM inventory_movements WHERE product_id IN (:productIds)', { replacements });
    await sequelize.query('DELETE FROM inventory_lots WHERE product_id IN (:productIds)', { replacements });
    await sequelize.query('DELETE FROM inventory_balances WHERE product_id IN (:productIds)', { replacements });
    await sequelize.query("DELETE FROM inventory_events WHERE notes IN ('POS sale stock issue', 'IT race stock') AND actor_id = :actor",
      { replacements: { actor: cashier.id } });
  }
  await sequelize.query('DELETE FROM inventory_locations WHERE id = :locationId', { replacements: { locationId } });
  await deleteFixtures();
  await sequelize.close();
});

async function stockedProduct(quantity) {
  const productId = await createProduct();
  productIds.push(productId);
  await inventoryService.receive({
    locationId,
    notes: 'IT race stock',
    accountingManaged: true, // no inventory journal for this fixture
    lines: [{ itemType: 'product', itemId: productId, quantity, unitCost: '5000' }]
  }, cashier.id);
  return productId;
}

/** Fires `CASHIERS` concurrent checkouts of one unit each and returns how many succeeded / failed by code. */
async function rush(productId) {
  const outcomes = await Promise.allSettled(Array.from({ length: CASHIERS }, () =>
    sequelize.transaction((transaction) => inventoryService.reservePosSale({
      saleId: randomUUID(), items: [{ productId, quantity: 1 }], actorId: cashier.id, warehouseId
    }, transaction))));
  const failures = outcomes.filter((outcome) => outcome.status === 'rejected').map((outcome) => outcome.reason);
  return {
    sold: outcomes.length - failures.length,
    codes: [...new Set(failures.map((error) => error.code ?? error.name))],
    unexpected: failures.filter((error) => error.code !== 'INSUFFICIENT_STOCK')
  };
}

const balance = async (productId) => (await sequelize.query(
  'SELECT on_hand::float AS "onHand", reserved::float AS reserved FROM inventory_balances WHERE product_id = :productId AND location_id = :locationId',
  { replacements: { productId, locationId }, type: 'SELECT' }))[0];

test(`${CASHIERS} cashiers buying the last unit at once: exactly one sale, stock never negative`, async () => {
  const productId = await stockedProduct(1);
  const result = await rush(productId);
  assert.equal(result.sold, 1, 'only one checkout may get the last unit');
  assert.deepEqual(result.unexpected, [], `losers fail with INSUFFICIENT_STOCK only, got ${result.codes}`);
  assert.deepEqual(await balance(productId), { onHand: 0, reserved: 0 });
});

test(`${CASHIERS} cashiers competing for 10 units: exactly 10 sales`, async () => {
  const productId = await stockedProduct(10);
  const result = await rush(productId);
  assert.equal(result.sold, 10);
  assert.deepEqual(result.unexpected, []);
  assert.deepEqual(await balance(productId), { onHand: 0, reserved: 0 });
  const [{ issued }] = await sequelize.query(
    'SELECT COALESCE(-SUM(quantity_delta), 0)::float AS issued FROM inventory_movements WHERE product_id = :productId AND quantity_delta < 0',
    { replacements: { productId }, type: 'SELECT' });
  assert.equal(issued, 10, 'the stock card shows exactly the units sold');
});
