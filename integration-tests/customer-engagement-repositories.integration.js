// Runs the customer engagement repository (raw SQL rewritten as model calls) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { Customer, CustomerSaleSurvey, CustomerWishlistShare, Product, ProductCompatibility, Sale, UserNotification } from '../src/config/models.js';
import { CustomerEngagementRepository } from '../src/repositories/customer-engagement-repository.js';
import { createUser, deleteFixtures } from './helpers.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('customer engagement repository: wishlist, stock subscriptions, recommendations and surveys', async () => {
  const repository = new CustomerEngagementRepository();
  const user = await createUser('admin');
  await inRolledBackTransaction(async (t) => {
    const options = { transaction: t };
    const key = randomUUID().slice(0, 6).toUpperCase();
    const product = (name, salePrice, stock, active = true) => Product.create({
      name: `IT ${name} ${key}`, sku: `IT-${name}-${key}`, category: 'Umum', salePrice, costPrice: 1, unit: 'pcs', stock, active
    }, options);
    const [cheaper, pricier, empty, inactive] = [await product('A', 80, 0), await product('B', 120, 5), await product('C', 50, 0), await product('D', 10, 3, false)];
    const customer = await Customer.create({ id: randomUUID(), name: 'IT Pelanggan Engagement', userId: user.id }, options);
    const customerId = customer.id;

    const [first] = await repository.addWishlist({ id: randomUUID(), customerId, productId: cheaper.id, price: 100 }, t);
    const [again] = await repository.addWishlist({ id: randomUUID(), customerId, productId: cheaper.id, price: 1 }, t);
    assert.deepEqual([again.id, again.savedPrice], [first.id, '100.00'], 'an existing entry keeps its saved price');
    await repository.addWishlist({ id: randomUUID(), customerId, productId: pricier.id, price: 100 }, t);
    await repository.addWishlist({ id: randomUUID(), customerId, productId: inactive.id, price: 10 }, t);
    const wishlist = Object.fromEntries((await repository.listWishlist({ customerId }, t)).map((row) => [row.sku, row]));
    assert.deepEqual(Object.keys(wishlist).sort(), [cheaper.sku, pricier.sku].sort(), 'inactive products are hidden');
    assert.deepEqual([wishlist[cheaper.sku].priceDropped, wishlist[cheaper.sku].priceIncreased, wishlist[pricier.sku].priceIncreased], [true, false, true]);
    assert.deepEqual(await repository.createWishlistShareCustomerWishlists({ customerId }, t), [{ count: 3 }]);
    const share = await CustomerWishlistShare.create({ customerId, tokenHash: 'x'.repeat(64), expiresAt: new Date(Date.now() + 86400000) }, options);
    assert.equal((await repository.getSharedWishlistCustomerWishlistShares2({ id: share.id }, t)).length, 2);
    assert.deepEqual(await repository.removeWishlist({ customerId, productId: pricier.id }, t), [[], { rowCount: 1 }]);
    assert.deepEqual(await repository.removeWishlist({ customerId, productId: pricier.id }, t), [[], { rowCount: 0 }]);

    const [subscription] = await repository.subscribeToStock({ id: randomUUID(), customerId, productId: empty.id }, t);
    assert.deepEqual(await repository.cancelStockSubscription({ customerId, productId: empty.id }, t), [[], { rowCount: 1 }]);
    const [resubscribed] = await repository.subscribeToStock({ id: randomUUID(), customerId, productId: empty.id }, t);
    assert.deepEqual([resubscribed.id, resubscribed.active], [subscription.id, true], 'a cancelled subscription is re-activated');
    assert.deepEqual((await repository.listStockSubscriptions({ customerId }, t)).map((row) => [row.sku, row.notifiedAt]), [[empty.sku, null]]);
    const notificationId = randomUUID();
    await repository.statementInsertUserNotifications({ id: notificationId, userId: user.id, body: 'ada', data: '{"productId":"x"}' }, t);
    await repository.statementInsertUserNotifications({ id: notificationId, userId: user.id, body: 'dua kali', data: '{}' }, t);
    const notification = await UserNotification.findByPk(notificationId, options);
    assert.deepEqual([notification.body, notification.data], ['ada', { productId: 'x' }]);

    await ProductCompatibility.create({ productId: cheaper.id, compatibleProductId: empty.id, note: 'cocok' }, options);
    await ProductCompatibility.create({ productId: pricier.id, compatibleProductId: cheaper.id, note: 'pasangan' }, options);
    await ProductCompatibility.create({ productId: inactive.id, compatibleProductId: cheaper.id, note: 'nonaktif' }, options);
    assert.deepEqual((await repository.recommendations({ productId: cheaper.id }, t)).map((row) => [row.sku, row.note]),
      [[pricier.sku, 'pasangan'], [empty.sku, 'cocok']], 'in-stock products first; inactive products left out');

    const sale = await Sale.create({
      userId: user.id, customerId, subtotal: 10, discountType: 'amount', discountValue: 0, discountAmount: 0, taxRate: 0, taxAmount: 0,
      total: 10, amountPaid: 10, changeDue: 0, status: 'done'
    }, options);
    assert.deepEqual((await repository.listMySurveys({ customerId }, t)).map((row) => [row.saleId, row.rating]), [[sale.id, null]]);
    await CustomerSaleSurvey.create({ id: randomUUID(), customerId, saleId: sale.id, rating: 5, reason: 'baik' }, options);
    assert.deepEqual((await repository.listMySurveys({ customerId }, t)).map((row) => [row.total, row.rating, row.reason]), [['10.00', 5, 'baik']]);
  });
});
