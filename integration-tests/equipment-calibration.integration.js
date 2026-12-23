import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createBranch, createUser, deleteFixtures, grantBranch, mockAuthentication, startApp, truncate } from './helpers.js';

await mockAuthentication();
const app = await startApp('/calibrations', '../src/routes/equipment-calibration-routes.js');
let admin; let scopedAdmin; let branchA; let branchB;

const createEquipment = async (branchId, active = true) => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO equipment(id,name,category,purchase_cost,asset_tag,branch_id,active,created_at,updated_at)
    VALUES (:id,:name,'Timbangan',0,:tag,:branchId,:active,now(),now())`,
  { replacements: { id, name: `IT Alat ${id.slice(0, 6)}`, tag: `AT-${id.slice(0, 6)}`, branchId, active } });
  return id;
};
const isoDay = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const certificate = (equipmentId, overrides = {}) => ({
  equipmentId, certificateNumber: `CAL-${randomUUID().slice(0, 6)}`, provider: 'Lab Metrologi', calibratedOn: isoDay(-300), expiresOn: isoDay(200), result: 'passed', ...overrides
});

beforeEach(async () => {
  await truncate('equipment_calibrations');
  await deleteFixtures();
  admin = await createUser('admin');
  scopedAdmin = await createUser('admin');
  branchA = await createBranch();
  branchB = await createBranch();
  await grantBranch(scopedAdmin.id, branchB);
});
after(async () => {
  await truncate('equipment_calibrations');
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('calibrations are classified by validity and sorted by expiry', async () => {
  const scale = await createEquipment(branchA);
  const post = (overrides) => app.call('POST', '/calibrations', { user: admin, body: certificate(scale, overrides) });
  assert.equal((await post({ certificateNumber: 'VALID' })).status, 201);
  await post({ certificateNumber: 'SOON', expiresOn: isoDay(10) });
  await post({ certificateNumber: 'EXPIRED', expiresOn: isoDay(-5) });
  await post({ certificateNumber: 'FAILED', result: 'failed', expiresOn: isoDay(100) });
  assert.equal((await app.call('POST', '/calibrations', { user: admin, body: certificate(await createEquipment(branchA, false)) })).status, 404);

  const all = await app.call('GET', '/calibrations', { user: admin });
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.data.map((row) => [row.certificateNumber, row.validity, row.daysUntilExpiry]),
    [['EXPIRED', 'expired', 0], ['SOON', 'due_soon', 10], ['FAILED', 'failed', 100], ['VALID', 'valid', 200]]);
  assert.match(all.body.data[0].equipmentName, /^IT Alat/);
  assert.match(all.body.data[0].assetTag, /^AT-/);
  for (const validity of ['expired', 'due_soon', 'failed', 'valid']) {
    const filtered = await app.call('GET', `/calibrations?validity=${validity}`, { user: admin });
    assert.deepEqual(filtered.body.data.map((row) => row.validity), [validity]);
  }
  assert.equal((await app.call('GET', '/calibrations?limit=2', { user: admin })).body.data.length, 2);
});

test('branch-scoped admins only see and change calibrations of equipment in their branches', async () => {
  const inA = await createEquipment(branchA);
  const inB = await createEquipment(branchB);
  const certA = await app.call('POST', '/calibrations', { user: admin, body: certificate(inA, { certificateNumber: 'A-1' }) });
  assert.equal((await app.call('POST', '/calibrations', { user: scopedAdmin, body: certificate(inA) })).status, 404);
  const certB = await app.call('POST', '/calibrations', { user: scopedAdmin, body: certificate(inB, { certificateNumber: 'B-1' }) });
  assert.equal(certB.status, 201);

  const scoped = await app.call('GET', '/calibrations', { user: scopedAdmin });
  assert.equal(scoped.status, 200);
  assert.deepEqual(scoped.body.data.map((row) => row.certificateNumber), ['B-1']);
  assert.equal((await app.call('PUT', `/calibrations/${certA.body.data.id}`, { user: scopedAdmin, body: certificate(inB) })).status, 404);
  assert.equal((await app.call('DELETE', `/calibrations/${certA.body.data.id}`, { user: scopedAdmin })).status, 404);

  const updated = await app.call('PUT', `/calibrations/${certB.body.data.id}`, { user: scopedAdmin, body: certificate(inB, { certificateNumber: 'B-2', result: 'conditional' }) });
  assert.deepEqual(updated.body.data, { id: certB.body.data.id });
  const [row] = (await app.call('GET', '/calibrations', { user: scopedAdmin })).body.data;
  assert.deepEqual([row.certificateNumber, row.result], ['B-2', 'conditional']);
  assert.deepEqual((await app.call('DELETE', `/calibrations/${certB.body.data.id}`, { user: scopedAdmin })).body.data, { deleted: true });
  assert.equal((await app.call('DELETE', `/calibrations/${certA.body.data.id}`, { user: admin })).status, 200);
  assert.equal((await app.call('GET', '/calibrations', { user: await createUser('kasir') })).status, 403);
});
