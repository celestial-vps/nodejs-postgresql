import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/hris-governance', '../src/routes/hris-governance-routes.js');
let adminA; let adminB; let employeeId;

const createEmployee = async () => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO hr_employees(id,employee_code,full_name,department,job_title,hire_date,created_at,updated_at)
    VALUES (:id,:code,'IT Karyawan','Toko','Kasir','2024-01-01',now(),now())`, { replacements: { id, code: `IT-${id.slice(0, 8)}` } });
  return id;
};
const cleanup = async () => {
  for (const table of ['hr_attendance_adjustment_requests', 'hr_training_reimbursements']) {
    await sequelize.query(`DELETE FROM ${table} WHERE employee_id IN (SELECT id FROM hr_employees WHERE employee_code LIKE 'IT-%')`);
  }
  await sequelize.query("DELETE FROM hr_candidate_references WHERE candidate_id IN (SELECT id FROM hr_candidates WHERE email LIKE '%@example.test')");
  await sequelize.query("DELETE FROM hr_candidates WHERE email LIKE '%@example.test'");
  await sequelize.query("DELETE FROM hr_org_structure_versions WHERE version_name LIKE 'IT %'");
  await sequelize.query("DELETE FROM hr_governance_audit WHERE actor_id IN (SELECT id FROM users WHERE email LIKE '%@example.test')");
  await sequelize.query("DELETE FROM hr_employees WHERE employee_code LIKE 'IT-%'");
  await deleteFixtures();
};

beforeEach(async () => {
  await cleanup();
  adminA = await createUser('admin');
  adminB = await createUser('admin');
  employeeId = await createEmployee();
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('attendance adjustments are listed by status and decided by someone other than the requester', async () => {
  const requested = await app.call('POST', '/hris-governance/attendance-adjustments', { user: adminA, body: { employeeId, checkOut: '2026-12-01T17:00:00Z', reason: 'Lupa absen pulang' } });
  assert.equal(requested.status, 201);
  const pending = await app.call('GET', '/hris-governance/attendance-adjustments', { user: adminA });
  assert.equal(pending.status, 200);
  assert.deepEqual(pending.body.data.map((row) => [row.id, row.full_name]), [[requested.body.data.id, 'IT Karyawan']]);
  assert.equal((await app.call('POST', `/hris-governance/attendance-adjustments/${requested.body.data.id}/decision`, { user: adminA, body: { decision: 'approved' } })).status, 404);
  const decided = await app.call('POST', `/hris-governance/attendance-adjustments/${requested.body.data.id}/decision`, { user: adminB, body: { decision: 'rejected', note: 'Tidak ada bukti' } });
  assert.equal(decided.body.data.status, 'rejected');
  assert.deepEqual((await app.call('GET', '/hris-governance/attendance-adjustments', { user: adminA })).body.data, []);
  assert.equal((await app.call('GET', '/hris-governance/attendance-adjustments?status=all', { user: adminA })).body.data.length, 1);
});

test('organization snapshots need another approver before they can be applied', async () => {
  const created = await app.call('POST', '/hris-governance/organization/snapshots', { user: adminA, body: { versionName: 'IT Struktur 2027', changeSummary: 'Gabung divisi', snapshot: { employees: [] } } });
  assert.equal(created.status, 201);
  const id = created.body.data.id;
  assert.equal((await app.call('POST', `/hris-governance/organization/snapshots/${id}/decision`, { user: adminA, body: { decision: 'approved' } })).status, 404);
  const approved = await app.call('POST', `/hris-governance/organization/snapshots/${id}/decision`, { user: adminB, body: { decision: 'approved' } });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.status, 'approved');
  assert.ok(approved.body.data.approved_at);
  assert.equal((await app.call('POST', `/hris-governance/organization/snapshots/${id}/apply`, { user: adminB })).status, 409);
  assert.equal((await app.call('POST', `/hris-governance/organization/snapshots/${id}/apply`, { user: adminA })).body.data.status, 'applied');
});

test('candidate references record the check time only once a result is known', async () => {
  const candidateId = randomUUID();
  await sequelize.query("INSERT INTO hr_candidates(id,full_name,email,created_at,updated_at) VALUES (:candidateId,'IT Kandidat',:email,now(),now())", { replacements: { candidateId, email: `${candidateId}@example.test` } });
  const post = (result) => app.call('POST', '/hris-governance/candidate-references', { user: adminA, body: { candidateId, referenceName: 'Pak Atasan', relationship: 'Atasan', ...(result ? { result } : {}) } });
  const pending = await post();
  assert.equal(pending.status, 201);
  assert.deepEqual([pending.body.data.result, pending.body.data.checked_at], ['pending', null]);
  const positive = await post('satisfactory');
  assert.equal(positive.status, 201);
  assert.ok(positive.body.data.checked_at);
  assert.equal((await app.call('GET', `/hris-governance/candidates/${candidateId}/references`, { user: adminA })).body.data.length, 2);
});

test('training reimbursements are approved by someone else and only paid after approval', async () => {
  const requested = await app.call('POST', '/hris-governance/training-reimbursements', { user: adminA, body: { employeeId, courseName: 'K3 Dasar', amount: 750000, reason: 'Wajib untuk gudang' } });
  assert.equal(requested.status, 201);
  const id = requested.body.data.id;
  const decide = (user, status) => app.call('POST', `/hris-governance/training-reimbursements/${id}/decision`, { user, body: { status } });
  assert.equal((await decide(adminA, 'approved')).status, 404);
  assert.equal((await decide(adminB, 'paid')).status, 404);
  assert.equal((await decide(adminB, 'approved')).body.data.status, 'approved');
  const paid = await decide(adminB, 'paid');
  assert.equal(paid.status, 200);
  assert.ok(paid.body.data.paid_at);
  assert.equal((await decide(adminB, 'rejected')).status, 404);
});

test('a rejected status-change decision rolls back the employee update made before the rejection', async () => {
  const recordId = randomUUID();
  await sequelize.query(`INSERT INTO hr_governance_records(id,record_type,subject_employee_id,status,title,payload,visibility,created_by,created_at,updated_at)
    VALUES (:recordId,'employment_status_change',:employeeId,'open','IT Nonaktifkan',CAST(:payload AS jsonb),'restricted',:actorId,now(),now())`,
  { replacements: { recordId, employeeId, payload: JSON.stringify({ status: 'inactive' }), actorId: adminA.id } });
  try {
    const selfApproval = await app.call('POST', `/hris-governance/records/${recordId}/decision`, { user: adminA, body: { status: 'approved' } });
    assert.equal(selfApproval.status, 403);
    const [employee] = await sequelize.query('SELECT status FROM hr_employees WHERE id=:employeeId', { replacements: { employeeId }, type: 'SELECT' });
    assert.equal(employee.status, 'active');
    const [{ count }] = await sequelize.query('SELECT count(*)::int AS count FROM hr_employee_history WHERE employee_id=:employeeId', { replacements: { employeeId }, type: 'SELECT' });
    assert.equal(count, 0);

    const approved = await app.call('POST', `/hris-governance/records/${recordId}/decision`, { user: adminB, body: { status: 'approved' } });
    assert.equal(approved.status, 200);
    const [after] = await sequelize.query('SELECT status FROM hr_employees WHERE id=:employeeId', { replacements: { employeeId }, type: 'SELECT' });
    assert.equal(after.status, 'inactive');
  } finally {
    await sequelize.query('DELETE FROM hr_employee_history WHERE employee_id=:employeeId', { replacements: { employeeId } });
    await sequelize.query('DELETE FROM hr_governance_records WHERE id=:recordId', { replacements: { recordId } });
  }
});
