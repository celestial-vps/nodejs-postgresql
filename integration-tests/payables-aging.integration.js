import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, createVendor, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/accounting', '../src/routes/accounting-routes.js');
const AS_OF = '2026-12-31';
let admin; let vendorA; let vendorB; let journalId;

const payable = async ({ vendorId, reference, issueDate = '2026-10-01', dueDate, total }) => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO accounting_open_items(id,kind,vendor_id,reference,description,issue_date,due_date,total,settled_amount,status,created_at,updated_at)
    VALUES (:id,'payable',:vendorId,:reference,'Tagihan pemasok',:issueDate,:dueDate,:total,0,'open',now(),now())`,
  { replacements: { id, vendorId, reference, issueDate, dueDate, total } });
  return id;
};
/** Records a payment and updates the item like the settlement flow does. */
const pay = async (openItemId, amount, paidAt) => {
  await sequelize.query(`INSERT INTO accounting_open_item_payments(id,open_item_id,paid_at,amount,payment_method,journal_id,created_at,updated_at)
    VALUES (gen_random_uuid(),:openItemId,:paidAt,:amount,'bank_transfer',:journalId,now(),now())`, { replacements: { openItemId, paidAt, amount, journalId } });
  await sequelize.query(`UPDATE accounting_open_items SET settled_amount = settled_amount + CAST(:amount AS numeric),
    status = CASE WHEN settled_amount + CAST(:amount AS numeric) >= total THEN 'paid' ELSE 'partial' END WHERE id = :openItemId`, { replacements: { openItemId, amount } });
};
const cleanup = async () => {
  await sequelize.query("DELETE FROM accounting_open_item_payments WHERE open_item_id IN (SELECT id FROM accounting_open_items WHERE reference LIKE 'IT-%')");
  await sequelize.query("DELETE FROM accounting_open_items WHERE reference LIKE 'IT-%'");
  // Posted journals are immutable (migration 190); test cleanup opts out for this transaction only.
  await sequelize.transaction(async (transaction) => {
    await sequelize.query("SET LOCAL app.allow_journal_mutation = 'on'", { transaction });
    await sequelize.query("DELETE FROM accounting_journals WHERE description LIKE 'IT %'", { transaction });
  });
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  admin = await createUser('admin');
  vendorA = await createVendor('IT Vendor Alfa');
  vendorB = await createVendor('IT Vendor Beta');
  journalId = randomUUID();
  await sequelize.query("INSERT INTO accounting_journals(id,entry_date,description,created_at,updated_at) VALUES (:journalId,'2026-12-01','IT Pembayaran',now(),now())", { replacements: { journalId } });
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

const aging = async (query = `asOf=${AS_OF}`) => app.call('GET', `/accounting/payables/aging?${query}`, { user: admin });
const ours = (body) => body.data.items.filter((item) => item.reference.startsWith('IT-'));

test('outstanding payables are bucketed by days past due on the as-of date', async () => {
  await payable({ vendorId: vendorA, reference: 'IT-NOTDUE', dueDate: '2027-01-05', total: 1000000 });
  await payable({ vendorId: vendorA, reference: 'IT-NODUE', dueDate: null, total: 50000 });
  await payable({ vendorId: vendorA, reference: 'IT-D10', dueDate: '2026-12-21', total: 200000 });
  await payable({ vendorId: vendorB, reference: 'IT-D45', dueDate: '2026-11-16', total: 300000 });
  await payable({ vendorId: vendorB, reference: 'IT-D75', dueDate: '2026-10-17', total: 400000 });
  await payable({ vendorId: vendorB, reference: 'IT-D120', dueDate: '2026-09-02', issueDate: '2026-08-01', total: 500000 });

  const response = await aging();
  assert.equal(response.status, 200);
  assert.equal(response.body.data.asOf, AS_OF);
  const byReference = Object.fromEntries(ours(response.body).map((item) => [item.reference, [item.bucket, item.daysPastDue, item.outstandingAmount]]));
  assert.deepEqual(byReference, {
    'IT-NOTDUE': ['current', 0, '1000000.00'], 'IT-NODUE': ['current', 0, '50000.00'], 'IT-D10': ['1-30', 10, '200000.00'],
    'IT-D45': ['31-60', 45, '300000.00'], 'IT-D75': ['61-90', 75, '400000.00'], 'IT-D120': ['90+', 120, '500000.00']
  });
  assert.deepEqual(response.body.data.buckets.map((b) => [b.bucket, b.count, b.outstandingAmount]), [
    ['current', 2, '1050000.00'], ['1-30', 1, '200000.00'], ['31-60', 1, '300000.00'], ['61-90', 1, '400000.00'], ['90+', 1, '500000.00']
  ]);
  assert.equal(response.body.data.totalOutstanding, '2450000.00');
  assert.deepEqual(response.body.data.dueSoon, { days: 7, count: 1, outstandingAmount: '1000000.00' });

  const vendors = Object.fromEntries(response.body.data.vendors.map((v) => [v.vendorName, v]));
  assert.equal(vendors['IT Vendor Alfa'].totalOutstanding, '1250000.00');
  assert.deepEqual(vendors['IT Vendor Alfa'].buckets, { current: '1050000.00', '1-30': '200000.00', '31-60': '0.00', '61-90': '0.00', '90+': '0.00' });
  assert.equal(vendors['IT Vendor Beta'].oldestDaysPastDue, 120);
  assert.deepEqual(response.body.data.vendors.map((v) => v.vendorName).filter((name) => name.startsWith('IT ')), ['IT Vendor Alfa', 'IT Vendor Beta'], 'largest exposure first (1.250.000 before 1.200.000)');
  assert.deepEqual(ours(response.body).map((item) => item.reference).slice(0, 2), ['IT-D120', 'IT-D75'], 'most overdue first');
});

test('the report reflects the as-of date: later issues and later payments are ignored', async () => {
  const partlyPaid = await payable({ vendorId: vendorA, reference: 'IT-PARTIAL', dueDate: '2026-12-01', total: 100000 });
  await pay(partlyPaid, 40000, '2026-12-10');
  const paidAfter = await payable({ vendorId: vendorA, reference: 'IT-PAIDLATER', dueDate: '2026-12-15', total: 70000 });
  await pay(paidAfter, 70000, '2027-01-10');
  const paidBefore = await payable({ vendorId: vendorA, reference: 'IT-PAIDBEFORE', dueDate: '2026-12-15', total: 80000 });
  await pay(paidBefore, 80000, '2026-12-20');
  await payable({ vendorId: vendorA, reference: 'IT-FUTURE', issueDate: '2027-01-05', dueDate: '2027-02-05', total: 90000 });
  await sequelize.query(`INSERT INTO accounting_open_items(id,kind,customer_id,reference,description,issue_date,due_date,total,status,created_at,updated_at)
    SELECT gen_random_uuid(),'receivable',c.id,'IT-AR','Piutang','2026-10-01','2026-10-31',999000,'open',now(),now() FROM customers c LIMIT 1`);

  const atYearEnd = await aging();
  assert.deepEqual(ours(atYearEnd.body).map((item) => [item.reference, item.paidAmount, item.outstandingAmount]).sort(), [
    ['IT-PAIDLATER', '0.00', '70000.00'], ['IT-PARTIAL', '40000.00', '60000.00']
  ]);
  const later = await aging('asOf=2027-01-31');
  assert.deepEqual(ours(later.body).map((item) => item.reference).sort(), ['IT-FUTURE', 'IT-PARTIAL']);
});

test('the report can be limited to one vendor and validates its input', async () => {
  await payable({ vendorId: vendorA, reference: 'IT-A1', dueDate: '2026-12-01', total: 10000 });
  await payable({ vendorId: vendorB, reference: 'IT-B1', dueDate: '2026-12-01', total: 20000 });
  const onlyB = await aging(`asOf=${AS_OF}&vendorId=${vendorB}`);
  assert.deepEqual(ours(onlyB.body).map((item) => item.reference), ['IT-B1']);
  assert.deepEqual(onlyB.body.data.vendors.map((v) => v.vendorId), [vendorB]);
  assert.equal((await aging('asOf=31-12-2026')).status, 400);
  assert.equal((await aging('vendorId=bukan-uuid')).status, 400);
  const today = await aging('');
  assert.equal(today.status, 200);
  assert.match(today.body.data.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await app.call('GET', '/accounting/payables/aging', { user: await createUser('kasir') })).status, 403);
});
