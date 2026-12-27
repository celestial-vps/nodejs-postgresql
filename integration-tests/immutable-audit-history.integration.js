import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { AuditLog, Product, ProductChangeHistory } from '../src/config/models.js';

const auditIds = [];
after(async () => {
  // Cleanup is the reviewed maintenance case the bypass exists for.
  if (auditIds.length) {
    await sequelize.transaction(async (transaction) => {
      await sequelize.query("SET LOCAL app.allow_audit_mutation = 'on'", { transaction });
      await AuditLog.destroy({ where: { id: auditIds }, transaction });
    });
  }
  await sequelize.close();
});

const createAuditLog = async () => {
  const row = await AuditLog.create({
    id: randomUUID(), action: 'it.audit', resourceType: 'it', method: 'POST', path: '/it', statusCode: 200, outcome: 'success'
  });
  auditIds.push(row.id);
  return row;
};

test('audit log rows cannot be updated or deleted directly', async () => {
  const row = await createAuditLog();
  await assert.rejects(AuditLog.update({ outcome: 'failure' }, { where: { id: row.id } }), /tidak dapat diubah/);
  await assert.rejects(AuditLog.destroy({ where: { id: row.id } }), /tidak dapat diubah/);
  assert.equal((await AuditLog.findByPk(row.id)).outcome, 'success');
});

test('a maintenance transaction can opt out explicitly', async () => {
  const row = await createAuditLog();
  await sequelize.transaction(async (transaction) => {
    await sequelize.query("SET LOCAL app.allow_audit_mutation = 'on'", { transaction });
    await AuditLog.destroy({ where: { id: row.id }, transaction });
  });
  assert.equal(await AuditLog.findByPk(row.id), null);
  // The opt-out is transaction-local: the next statement is protected again.
  const next = await createAuditLog();
  await assert.rejects(AuditLog.destroy({ where: { id: next.id } }), /tidak dapat diubah/);
});

test('product price changes keep before/after history, which survives direct edits but follows product deletion', async () => {
  const product = await Product.create({
    id: randomUUID(), name: 'IT Produk Audit', sku: `IT-AUDIT-${Date.now()}`, category: 'IT', salePrice: '1000.00', costPrice: '500.00', unit: 'pcs'
  });
  await product.update({ salePrice: '1250.00' });
  const [history] = await ProductChangeHistory.findAll({ where: { productId: product.id }, raw: true });
  assert.equal(history.beforeValues.sale_price, 1000);
  assert.equal(history.afterValues.sale_price, 1250);
  await assert.rejects(ProductChangeHistory.update({ afterValues: {} }, { where: { id: history.id } }), /tidak dapat diubah/);
  // ON DELETE CASCADE is a referential action, so deleting the product still works.
  await product.destroy();
  assert.equal(await ProductChangeHistory.count({ where: { productId: product.id } }), 0);
});
