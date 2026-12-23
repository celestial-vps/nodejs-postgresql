// Recruitment offers (templates, creation, approval by another user) and performance calibrations through the HRIS
// governance repository. Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { HRCandidate, HREmployee, HRPerformanceCycle } from '../src/config/models.js';
import { HrisGovernanceRepository } from '../src/repositories/hris-governance-repository.js';
import { createUser, deleteFixtures } from './helpers.js';

const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('HRIS governance: offer templates, offers with names, four-eyes decision and calibrations per cycle', async () => {
  const repository = new HrisGovernanceRepository();
  const [recruiter, approver] = [await createUser('admin', { name: 'IT Perekrut' }), await createUser('admin', { name: 'IT Penyetuju' })];
  await inRolledBackTransaction(async (t) => {
    const key = `IT${randomUUID().slice(0, 6)}`;
    const [template] = await repository.saveOfferTemplate({ id: randomUUID(), code: key, name: `IT Template ${key}`, body: 'Gaji {{gaji}}', fields: '["gaji"]', actorId: recruiter.id }, t);
    assert.ok((await repository.listOfferTemplates({}, t)).some((row) => row.id === template.id && row.fields[0] === 'gaji'));

    const candidate = await HRCandidate.create({ fullName: 'IT Kandidat Offer', email: `${key}@example.com`, stage: 'offer' }, { transaction: t });
    const [offer] = await repository.createOffer({ id: randomUUID(), candidateId: candidate.id, templateId: template.id, data: '{"gaji":5000000}', actorId: recruiter.id }, t);
    const [listed] = (await repository.listOffers({ status: 'pending_approval' }, t)).filter((row) => row.id === offer.id);
    assert.deepEqual([listed.candidate_name, listed.template_name, listed.requested_by_name, listed.offer_data], ['IT Kandidat Offer', template.name, 'IT Perekrut', { gaji: 5000000 }]);
    assert.deepEqual(await repository.decideOffer({ id: offer.id, decision: 'approved', actorId: recruiter.id, note: null }, t), [], 'the requester cannot approve the own offer');
    const [approved] = await repository.decideOffer({ id: offer.id, decision: 'approved', actorId: approver.id, note: 'ok' }, t);
    assert.equal(approved.status, 'approved');
    const [afterDecision] = (await repository.listOffers({ status: 'approved' }, t)).filter((row) => row.id === offer.id);
    assert.equal(afterDecision.decided_by_name, 'IT Penyetuju');

    const cycle = await HRPerformanceCycle.create({ id: randomUUID(), code: key, name: 'IT Siklus', startsOn: '2091-01-01', endsOn: '2091-12-31' }, { transaction: t });
    const employee = await HREmployee.create({ id: randomUUID(), employeeCode: key, fullName: 'IT Karyawan Kalibrasi', department: 'IT', jobTitle: 'Staf', hireDate: '2024-01-01' }, { transaction: t });
    await repository.calibratePerformance({ id: randomUUID(), cycleId: cycle.id, department: 'IT', employeeId: employee.id, originalScore: 72.5, calibratedScore: 80, reason: 'IT kalibrasi', actorId: approver.id }, t);
    const calibrations = await repository.listCalibrations({ cycleId: cycle.id }, t);
    assert.deepEqual(calibrations.map((row) => [row.employee_code, row.original_score, row.calibrated_score, row.calibrated_by_name]), [[key, '72.50', '80.00', 'IT Penyetuju']]);
    assert.deepEqual(await repository.listCalibrations({ cycleId: randomUUID() }, t), []);
  });
});
