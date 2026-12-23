import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { createBranch, createUser, deleteFixtures, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const registers = await startApp('/registers', '../src/routes/operational-register-routes.js');
const taxes = await startApp('/tax-submissions', '../src/routes/manual-tax-submission-routes.js');
const emissions = await startApp('/emissions', '../src/routes/sustainability-emissions-routes.js');
const TABLES = ['admin_operational_records', 'manual_tax_submissions', 'sustainability_emission_activities'];
let adminA; let adminB;
const royalty = (overrides = {}) => ({
  franchisee: 'PT Mitra', period: '2026-11', grossSales: 1000000, royaltyRate: 5, amountDue: 50000, dueDate: '2026-12-10', ...overrides
});

beforeEach(async () => {
  await truncate(...TABLES);
  await deleteFixtures();
  adminA = await createUser('admin');
  adminB = await createUser('admin');
});
after(async () => {
  await truncate(...TABLES);
  await deleteFixtures();
  await Promise.all([registers.close(), taxes.close(), emissions.close()]);
  await sequelize.close();
});

test('operational records are validated per module, reviewed by someone else and listed by review priority', async () => {
  const base = '/registers/franchise-royalties/records';
  assert.equal((await registers.call('POST', base, { user: adminA, body: { title: 'Kurang data', data: { franchisee: 'PT Mitra' } } })).status, 400);
  const first = await registers.call('POST', base, { user: adminA, body: { title: 'Royalti November', data: royalty() } });
  assert.equal(first.status, 201);
  assert.match(first.body.data.reference, /^OPS-FRANCHIS-\d{8}-[0-9A-F]{6}$/);
  assert.equal(first.body.data.status, 'pending_review');
  assert.equal(first.body.data.data.franchisee, 'PT Mitra');
  const second = await registers.call('POST', base, { user: adminA, body: { title: 'Royalti Oktober', data: royalty({ period: '2026-10' }) } });

  const review = (id, user, decision, note) => registers.call('PATCH', `${base}/${id}/review`, { user, body: { decision, note } });
  assert.equal((await review(first.body.data.id, adminA, 'approved')).status, 403);
  assert.equal((await review(first.body.data.id, adminB, 'closed')).status, 409);
  const approved = await review(first.body.data.id, adminB, 'approved', 'Sesuai');
  assert.equal(approved.status, 200);
  assert.deepEqual([approved.body.data.status, approved.body.data.reviewNote], ['approved', 'Sesuai']);
  assert.equal((await review(first.body.data.id, adminB, 'rejected')).status, 409);

  const list = await registers.call('GET', base, { user: adminA });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.map((row) => [row.title, row.status]), [['Royalti Oktober', 'pending_review'], ['Royalti November', 'approved']]);
  assert.equal(list.body.data[1].reviewedByName, adminB.name);
  assert.equal(list.body.data[1].createdByName, adminA.name);
  assert.deepEqual((await registers.call('GET', `${base}?status=approved`, { user: adminA })).body.data.map((row) => row.title), ['Royalti November']);
  assert.equal((await review(first.body.data.id, adminA, 'closed')).body.data.status, 'closed');
  assert.deepEqual((await registers.call('GET', '/registers/supplier-rebates/records', { user: adminA })).body.data, []);
  assert.equal((await review(second.body.data.id, adminB, 'rejected')).body.data.status, 'rejected');
});

test('manual tax submissions follow draft -> exported -> submitted -> accepted/rejected', async () => {
  const created = await taxes.call('POST', '/tax-submissions', { user: adminA, body: {
    documentType: 'e_faktur', periodStart: '2026-11-01', periodEnd: '2026-11-30', documentCount: 12, taxAmount: 1100000
  } });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'draft');
  const id = created.body.data.id;
  assert.equal((await taxes.call('POST', '/tax-submissions', { user: adminA, body: {
    documentType: 'e_faktur', periodStart: '2026-11-30', periodEnd: '2026-11-01', documentCount: 1, taxAmount: 1
  } })).status, 400);
  const change = (body) => taxes.call('PATCH', `/tax-submissions/${id}`, { user: adminA, body });
  assert.equal((await change({ status: 'submitted' })).status, 409);
  assert.equal((await change({ status: 'exported', notes: 'CSV diunduh' })).body.data.status, 'exported');
  const submitted = await change({ status: 'submitted', externalReference: 'BPE-001' });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.data.external_reference, 'BPE-001');
  assert.equal(submitted.body.data.notes, 'CSV diunduh');
  assert.ok(submitted.body.data.submitted_at);
  const rejected = await change({ status: 'rejected' });
  assert.equal(rejected.body.data.status, 'rejected');
  const resubmitted = await change({ status: 'submitted' });
  assert.equal(resubmitted.body.data.submitted_at, submitted.body.data.submitted_at);
  assert.equal((await change({ status: 'accepted' })).body.data.status, 'accepted');
  const list = await taxes.call('GET', '/tax-submissions', { user: adminA });
  assert.deepEqual(list.body.data.map((row) => [row.id, row.created_by_name]), [[id, adminA.name]]);
  assert.equal((await taxes.call('PATCH', '/tax-submissions/00000000-0000-4000-8000-000000000000', { user: adminA, body: { status: 'exported' } })).status, 404);
});

test('emission activities compute kg CO2e and are summarised per category within the period, branch and category filters', async () => {
  const branchA = await createBranch();
  const branchB = await createBranch();
  const post = (body) => emissions.call('POST', '/emissions', { user: adminA, body: {
    branchId: branchA, activityDate: '2026-11-10', category: 'electricity', description: 'Listrik', quantity: 100, unit: 'kWh',
    emissionFactor: 0.85, factorSource: 'ESDM 2023', ...body
  } });
  const created = await post({});
  assert.equal(created.status, 201);
  assert.equal(created.body.data.kgCo2e, '85.00000000');
  assert.equal(created.body.data.quantity, '100.0000');
  await post({ category: 'fuel', quantity: 10, emissionFactor: 2.31, activityDate: '2026-11-11' });
  await post({ branchId: branchB, quantity: 50, activityDate: '2026-11-12' });
  await post({ activityDate: '2026-12-01' });

  const all = await emissions.call('GET', '/emissions?from=2026-11-01&to=2026-11-30', { user: adminA });
  assert.equal(all.status, 200);
  assert.equal(all.body.data.totalKgCo2e, '150.60000000');
  assert.deepEqual(all.body.data.byCategory, [
    { category: 'electricity', activityCount: 2, kgCo2e: '127.50000000' },
    { category: 'fuel', activityCount: 1, kgCo2e: '23.10000000' }
  ]);
  assert.deepEqual(all.body.data.entries.map((row) => row.activityDate), ['2026-11-12', '2026-11-11', '2026-11-10']);
  assert.match(all.body.data.entries[0].branchName, /^IT Cabang/);
  const branchOnly = await emissions.call('GET', `/emissions?from=2026-11-01&to=2026-11-30&branchId=${branchA}&category=electricity`, { user: adminA });
  assert.equal(branchOnly.status, 200);
  assert.deepEqual(branchOnly.body.data.entries.map((row) => row.kgCo2e), ['85.00000000']);
  assert.equal(branchOnly.body.data.totalKgCo2e, '108.10000000');
  assert.equal((await emissions.call('GET', '/emissions?from=2026-11-30&to=2026-11-01', { user: adminA })).status, 400);
});
