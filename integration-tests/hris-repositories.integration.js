// Runs the HRIS repository methods whose raw SQL was rewritten as model calls against the migrated schema.
// Everything happens in one transaction that is rolled back, so the test database keeps no fixtures.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  HRAttendanceRecord, HRCandidate, HRCompetency, HREmployee, HREmployeeAsset, HRGovernanceRecord, HRJobOpening, HRLeavePolicy,
  HROrgStructureVersion, HRPerformanceCycle, HRSafetyIncident, HRSurveyDefinition, HRTrainingReimbursement, HRWorkCalendar
} from '../src/config/models.js';
import { HrisGovernanceRepository } from '../src/repositories/hris-governance-repository.js';
import { createUser } from './helpers.js';

const KEY = `IT${randomUUID().slice(0, 6)}`;
const rollback = Object.assign(new Error('rollback'), { rollback: true });
/** Runs the work in a transaction that is always rolled back. */
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });
const employee = (transaction, overrides = {}) => HREmployee.create({
  id: randomUUID(), employeeCode: `${KEY}-${randomUUID().slice(0, 4)}`, fullName: 'IT Karyawan', department: 'IT', jobTitle: 'Staf',
  hireDate: '2024-01-01', ...overrides
}, { transaction });

after(() => sequelize.close());

test('HRIS governance repository: competencies, patterns, leave rules, recruitment and goals', async () => {
  const repository = new HrisGovernanceRepository();
  const actor = await createUser('admin');
  await inRolledBackTransaction(async (transaction) => {
    const staff = await employee(transaction);

    const competency = await HRCompetency.create({ id: randomUUID(), code: KEY, name: 'IT Kompetensi' }, { transaction });
    const [first] = await repository.assessCompetency({ id: randomUUID(), employeeId: staff.id, competencyId: competency.id, level: 2, actorId: actor.id, evidence: 'awal' }, transaction);
    const [second] = await repository.assessCompetency({ id: randomUUID(), employeeId: staff.id, competencyId: competency.id, level: 4, actorId: actor.id, evidence: 'ulang' }, transaction);
    assert.equal(second.id, first.id, 'one assessment per employee and competency');
    assert.deepEqual([second.assessed_level, second.evidence], [4, 'ulang']);

    await HRWorkCalendar.create({ id: randomUUID(), calendarDate: '2026-12-25', name: 'IT Natal', isWorkingDay: false }, { transaction });
    assert.ok((await repository.workCalendars({ branchId: null, from: '2026-12-01', to: '2026-12-31' }, transaction)).some((row) => row.name === 'IT Natal'));

    const [pattern] = await repository.saveWorkPattern({ id: randomUUID(), code: KEY, name: 'Pola A', rules: '{"days":5}', department: 'IT', jobTitle: null, actorId: actor.id }, transaction);
    const [pattern2] = await repository.saveWorkPattern({ id: randomUUID(), code: KEY, name: 'Pola B', rules: '{"days":6}', department: 'IT', jobTitle: null, actorId: actor.id }, transaction);
    assert.equal(pattern2.id, pattern.id);
    assert.deepEqual(pattern2.rules, { days: 6 });
    assert.ok(Array.isArray(await repository.employeeWorkPatterns({ employeeId: staff.id }, transaction)));

    const attendance = await HRAttendanceRecord.create({ id: randomUUID(), employeeId: staff.id, attendanceDate: '2026-12-01', status: 'present', checkInAt: '2026-12-01T01:00:00Z' }, { transaction });
    assert.deepEqual(await repository.applyAttendanceCorrection({ attendanceId: attendance.id, employeeId: staff.id, checkIn: null, checkOut: '2026-12-01T10:00:00Z', actorId: actor.id, note: 'koreksi' }, transaction), []);
    await attendance.reload({ transaction });
    assert.equal(attendance.checkInAt.toISOString(), '2026-12-01T01:00:00.000Z', 'a null check-in keeps the recorded time');
    assert.equal(attendance.correctionNote, 'koreksi');
    assert.ok(Array.isArray(await repository.attendanceAdjustments({ status: 'all' }, transaction)));

    const policy = await HRLeavePolicy.create({ id: randomUUID(), code: KEY, name: 'IT Cuti' }, { transaction });
    await repository.saveCarryoverRule({ id: randomUUID(), policyId: policy.id, maxDays: 3, expiryMonths: 6 }, transaction);
    const [rule] = await repository.saveCarryoverRule({ id: randomUUID(), policyId: policy.id, maxDays: 5, expiryMonths: 6 }, transaction);
    assert.equal(Number(rule.max_days), 5);
    assert.ok((await repository.carryoverRules({}, transaction)).some((row) => row.policy_name === 'IT Cuti'));

    const opening = await HRJobOpening.create({ id: randomUUID(), title: 'IT Lowongan', department: 'IT', description: 'x', openingDate: '2026-12-01' }, { transaction });
    const candidate = await HRCandidate.create({ id: randomUUID(), openingId: opening.id, fullName: 'IT Kandidat', email: `${KEY}@example.com`, stage: 'rejected', closureReason: 'IT alasan' }, { transaction });
    assert.ok(Array.isArray(await repository.candidateAssessments({ candidateId: candidate.id }, transaction)));
    const [pendingReference] = await repository.createCandidateReference({ id: randomUUID(), candidateId: candidate.id, referenceName: 'A', relationship: 'atasan', contactNote: null, result: 'pending', actorId: actor.id, notes: null }, transaction);
    assert.equal(pendingReference.checked_at, null);
    assert.ok((await repository.candidateStages({}, transaction)).some((row) => row.stage === 'rejected' && typeof row.count === 'number'));
    assert.ok((await repository.candidateClosureReasons({}, transaction)).some((row) => row.closure_reason === 'IT alasan'));
    assert.ok(Array.isArray(await repository.listInternalInterests({ openingId: opening.id }, transaction)));
    assert.deepEqual(await repository.decideInternalInterest({ id: randomUUID(), status: 'reviewing', actorId: actor.id }, transaction), []);

    const [template] = await repository.saveOfferTemplate({ id: randomUUID(), code: KEY, name: 'Offer', body: 'Isi', fields: '["gaji"]', actorId: actor.id }, transaction);
    assert.deepEqual(template.fields, ['gaji']);

    const cycle = await HRPerformanceCycle.create({ id: randomUUID(), code: KEY, name: 'IT Siklus', startsOn: '2026-01-01', endsOn: '2026-12-31' }, { transaction });
    const [goal] = await repository.savePerformanceGoal({ id: randomUUID(), cycleId: cycle.id, employeeId: staff.id, parentGoalId: null, title: 'Target', description: null, measure: 'unit', target: 10, weight: 50, actorId: actor.id, dueDate: '2026-12-31' }, transaction);
    assert.equal(goal.status, 'draft');
    assert.equal(goal.history.length, 1);
    const [progressed] = await repository.updatePerformanceGoal({ id: goal.id, actualValue: 4, status: null, action: 'progress', actorId: actor.id }, transaction);
    assert.equal(Number(progressed.actual_value), 4);
    assert.equal(progressed.status, 'draft', 'a null status keeps the stored one');
    assert.deepEqual(progressed.history.map((entry) => entry.action), ['created', 'progress']);
    const [listedGoal] = (await repository.listPerformanceGoals({ employeeId: staff.id }, transaction));
    assert.deepEqual([listedGoal.employee_name, listedGoal.cycle_name], ['IT Karyawan', 'IT Siklus']);
    assert.ok(Array.isArray(await repository.positionLevels({}, transaction)));
  });
});

test('HRIS governance repository: snapshots, surveys, safety, assets, reimbursements and records', async () => {
  const repository = new HrisGovernanceRepository();
  const creator = await createUser('admin');
  const approver = await createUser('admin');
  await inRolledBackTransaction(async (transaction) => {
    const staff = await employee(transaction);

    const snapshot = await HROrgStructureVersion.create({ id: randomUUID(), versionName: KEY, snapshot: {}, changeSummary: 'x', status: 'draft', createdBy: creator.id }, { transaction });
    assert.deepEqual(await repository.decideOrganizationSnapshot({ id: snapshot.id, decision: 'approved', actorId: creator.id }, transaction), [], 'the creator cannot approve');
    const [approved] = await repository.decideOrganizationSnapshot({ id: snapshot.id, decision: 'approved', actorId: approver.id }, transaction);
    assert.equal(approved.status, 'approved');
    assert.ok(approved.approved_at instanceof Date);

    const survey = await HRSurveyDefinition.create({ id: randomUUID(), code: KEY, title: 'IT Survei', questions: [], status: 'open' }, { transaction });
    assert.equal((await repository.findOpenSurvey({ surveyId: survey.id }, transaction)).length, 1);
    assert.deepEqual((await repository.surveySummary({ surveyId: survey.id }, transaction))[0].response_count, 0);
    assert.deepEqual(await repository.surveySummary({ surveyId: randomUUID() }, transaction), []);

    const incident = await HRSafetyIncident.create({ id: randomUUID(), employeeId: staff.id, occurredAt: new Date(), incidentType: 'slip', severity: 'low', description: 'x', status: 'reported' }, { transaction });
    const [unchanged] = await repository.updateSafetyIncident({ id: incident.id, status: null, investigatorId: null, actions: null }, transaction);
    assert.equal(unchanged.status, 'reported');
    const [investigated] = await repository.updateSafetyIncident({ id: incident.id, status: 'investigating', investigatorId: null, actions: '[{"step":"cek"}]' }, transaction);
    assert.deepEqual([investigated.status, investigated.corrective_actions], ['investigating', [{ step: 'cek' }]]);
    for (const method of ['healthChecks', 'certifications', 'listTrainingReimbursements', 'employeeAssets']) {
      assert.ok(Array.isArray(await repository[method]({ employeeId: staff.id }, transaction)), method);
    }

    const asset = await HREmployeeAsset.create({ id: randomUUID(), employeeId: staff.id, assetType: 'laptop', assetTag: KEY, issuedOn: '2026-01-01' }, { transaction });
    const [returned] = await repository.returnEmployeeAsset({ id: asset.id, returnedOn: null, condition: 'baik', actorId: creator.id, notes: null }, transaction);
    assert.match(String(returned.returned_on), /^\d{4}-\d{2}-\d{2}/);
    assert.deepEqual(await repository.returnEmployeeAsset({ id: asset.id, returnedOn: null, condition: 'baik', actorId: creator.id, notes: null }, transaction), []);

    const claim = await HRTrainingReimbursement.create({ id: randomUUID(), employeeId: staff.id, courseName: 'IT', amount: 1000, reason: 'x', status: 'pending', createdBy: creator.id }, { transaction });
    assert.deepEqual(await repository.decideTrainingReimbursement({ id: claim.id, status: 'approved', actorId: creator.id }, transaction), []);
    assert.equal((await repository.decideTrainingReimbursement({ id: claim.id, status: 'approved', actorId: approver.id }, transaction))[0].status, 'approved');
    const [paid] = await repository.decideTrainingReimbursement({ id: claim.id, status: 'paid', actorId: approver.id }, transaction);
    assert.ok(paid.paid_at instanceof Date);

    const record = await HRGovernanceRecord.create({ id: randomUUID(), recordType: 'onboarding_task', employeeId: staff.id, status: 'open', title: 'IT', payload: { a: 1 }, dueAt: '2020-01-01', createdBy: creator.id }, { transaction });
    const listed = await repository.list({ type: 'onboarding_task', status: null, branchId: null, department: null, employeeId: staff.id, limit: 10, offset: 0 }, transaction);
    assert.equal(listed.find((row) => row.id === record.id).employee_name, 'IT Karyawan');
    assert.ok((await repository.overdueOnboardingTasks({}, transaction))[0].total >= 1);
    const [decided] = await repository.decideGovernanceRecord({ id: record.id, status: 'completed', actorId: approver.id, note: 'beres' }, transaction);
    assert.deepEqual(decided.payload, { a: 1, decisionNote: 'beres' });

    assert.deepEqual(await repository.insertEmployeeStatusHistory({ id: randomUUID(), employeeId: staff.id, effectiveDate: null, oldValue: '{"status":"active"}', newValue: '{"status":"leave"}', reason: 'cuti', actorId: creator.id }, transaction), []);
    assert.ok(Array.isArray(await repository.listTemporaryAccess({}, transaction)));
  });
  assert.ok(Array.isArray(await repository.listSurveys(true)));
  assert.ok(Array.isArray(await repository.safetyIncidents('reported')));
});

test('HRIS financial operations repository: liabilities, travel advances, benefits and employee lists', async () => {
  const { HrisFinancialOperationsRepository } = await import('../src/repositories/hris-financial-operations-repository.js');
  const { HRBenefitPlan, HREmployeeBenefit, HRPayrollLiabilitySettlement, HRPayrollRun, HRTravelAdvance, HRTravelPolicy } = await import('../src/config/models.js');
  const repository = new HrisFinancialOperationsRepository();
  const creator = await createUser('admin');
  const approver = await createUser('admin');
  await inRolledBackTransaction(async (transaction) => {
    const staff = await employee(transaction, { jobTitle: 'IT Kurir' });
    assert.equal((await repository.requestCompensationChangeEmployees({ id: staff.id }, transaction)).employee_code, staff.employeeCode);

    const run = await HRPayrollRun.create({ id: randomUUID(), payrollMonth: '2091-01-01', rulesSnapshot: {}, status: 'draft' }, { transaction });
    assert.equal(await repository.decideCompensationChangePayrollFinanceEntries({ date: '2091-01-15' }, transaction), null);
    const liability = await HRPayrollLiabilitySettlement.create({ id: randomUUID(), payrollRunId: run.id, liabilityType: 'pph21', amount: '100.50' }, { transaction });
    const [open] = await repository.listLiabilities({ runId: run.id }, transaction);
    assert.deepEqual([open.payroll_month, open.outstanding_amount], ['2091-01-01', '100.50']);
    assert.equal((await repository.setLiabilitySettlement({ id: liability.id, settledAmount: '40.25', dueDate: null, reference: null }, transaction)).status, 'partial');
    const settled = await repository.setLiabilitySettlement({ id: liability.id, settledAmount: '100.50', dueDate: '2091-02-10', reference: 'TRF-1' }, transaction);
    assert.deepEqual([settled.status, settled.reference], ['settled', 'TRF-1']);
    assert.deepEqual(await repository.listLiabilities({ runId: run.id }, transaction), []);
    for (const method of ['listPayrollCorrections', 'listPeriodReopenRequests']) {
      assert.ok(Array.isArray(await repository[method]({ runId: run.id }, transaction)), method);
    }

    await HRTravelPolicy.create({ id: randomUUID(), dailyLimit: 100, effectiveFrom: '2090-01-01', active: true }, { transaction });
    const specific = await HRTravelPolicy.create({ id: randomUUID(), roleCode: 'IT Kurir', dailyLimit: 200, effectiveFrom: '2090-01-01', active: true }, { transaction });
    assert.equal((await repository.createTravelAdvanceTravelPolicies({ startDate: '2091-03-01', jobTitle: 'IT Kurir', destination: null }, transaction)).id, specific.id,
      'a policy for the job title wins over a general one');

    const advance = await HRTravelAdvance.create({ id: randomUUID(), employeeId: staff.id, purpose: 'x', destination: 'Bandung', startDate: '2091-03-01', endDate: '2091-03-02', amount: '0.30', status: 'pending', createdBy: creator.id }, { transaction });
    assert.equal(await repository.decideTravelAdvance({ id: advance.id, from: 'pending', to: 'approved', actorId: creator.id }, transaction), null, 'the creator cannot decide');
    assert.equal((await repository.decideTravelAdvance({ id: advance.id, from: 'pending', to: 'approved', actorId: approver.id }, transaction)).approved_by, approver.id);
    assert.ok((await repository.decideTravelAdvance({ id: advance.id, from: 'approved', to: 'paid', actorId: approver.id }, transaction)).paid_at instanceof Date);
    assert.equal(await repository.settleTravelAdvance({ id: advance.id, accountedAmount: '0.30', returnedAmount: '0.01', notes: null }, transaction), null, 'cannot exceed the advance');
    assert.equal((await repository.settleTravelAdvance({ id: advance.id, accountedAmount: '0.10', returnedAmount: '0.20', notes: 'ok' }, transaction)).status, 'settled',
      '0.1 + 0.2 settles 0.3 exactly');

    const plan = await HRBenefitPlan.create({ id: randomUUID(), code: KEY, name: 'IT Asuransi', category: 'health', employerCost: 50, employeeCost: 10 }, { transaction });
    await HREmployeeBenefit.create({ id: randomUUID(), employeeId: staff.id, benefitPlanId: plan.id, effectiveFrom: '2091-01-01', status: 'active' }, { transaction });
    const benefit = (await repository.listEmployeeBenefits({}, transaction)).find((row) => row.employee_id === staff.id);
    assert.deepEqual([benefit.plan_code, benefit.full_name], [KEY, 'IT Karyawan']);
    assert.ok(Array.isArray(await repository.listBenefitInvoices({}, transaction)));
    assert.ok(Array.isArray(await repository.listTaxDocuments({ employeeId: staff.id }, transaction)));
    assert.ok(Array.isArray(await repository.postPayrollCorrectionAccountingAccounts({ codes: ['1-1000'] }, transaction)));
  });
  for (const method of ['listCompensationChanges', 'listTravelAdvances', 'listEmployeeLoans']) {
    assert.ok(Array.isArray(await repository[method]('all')), method);
    assert.ok(Array.isArray(await repository[method]('pending')), method);
  }
});

test('HRIS workforce planning, employee experience, finance and core repositories', async () => {
  const { HrWorkforcePlanningRepository } = await import('../src/repositories/hr-workforce-planning-repository.js');
  const { HrisEmployeeExperienceRepository } = await import('../src/repositories/hris-employee-experience-repository.js');
  const { HrisFinanceRepository } = await import('../src/repositories/hris-finance-repository.js');
  const { HrisRepository } = await import('../src/repositories/hris-repository.js');
  const models = await import('../src/config/models.js');
  const workforce = new HrWorkforcePlanningRepository();
  const experience = new HrisEmployeeExperienceRepository();
  const finance = new HrisFinanceRepository();
  const hris = new HrisRepository();
  const actor = await createUser('admin');
  await inRolledBackTransaction(async (transaction) => {
    const branch = await models.StoreBranch.create({ id: randomUUID(), code: KEY, name: 'IT Cabang HR' }, { transaction });
    const staff = await employee(transaction, { branchId: branch.id, email: `${KEY.toLowerCase()}@example.com` });
    const colleague = await employee(transaction, { branchId: branch.id, fullName: 'IT Rekan' });
    const morning = await models.HRShiftTemplate.create({ id: randomUUID(), name: `${KEY} Pagi`, startTime: '07:00', endTime: '15:00' }, { transaction });
    const evening = await models.HRShiftTemplate.create({ id: randomUUID(), name: `${KEY} Sore`, startTime: '15:00', endTime: '23:00' }, { transaction });

    // Workforce planning: upsert per employee and day, listings, swap.
    const day = { employeeId: staff.id, branchId: branch.id, workDate: '2099-06-01', notes: null, userId: actor.id };
    const [first] = await workforce.createShiftAssignmentInsertShiftAssignments({ id: randomUUID(), shiftId: morning.id, ...day }, transaction);
    const [second] = await workforce.createShiftAssignmentInsertShiftAssignments({ id: randomUUID(), shiftId: evening.id, ...day }, transaction);
    assert.deepEqual([second.id, second.shiftId], [first.id, evening.id], 'one assignment per employee and day');
    const [theirs] = await workforce.createShiftAssignmentInsertShiftAssignments({ id: randomUUID(), ...day, employeeId: colleague.id, shiftId: morning.id }, transaction);
    const schedule = await workforce.listSchedule({ from: '2099-06-01', to: '2099-06-01', branchId: branch.id }, transaction);
    assert.deepEqual(schedule.map((row) => row.employeeName).sort(), ['IT Karyawan', 'IT Rekan']);
    assert.equal(schedule[0].branchCode, KEY);
    assert.equal((await workforce.listMySchedule({ employeeId: staff.id, from: '2099-06-01', to: '2099-06-30' }, transaction))[0].shiftName, `${KEY} Sore`);
    await models.HRShiftStaffingRequirement.create({ id: randomUUID(), branchId: branch.id, shiftId: morning.id, dayOfWeek: 1, requiredCount: 2 }, { transaction });
    assert.equal((await workforce.listRequirements({ branchId: branch.id }, transaction))[0].shiftName, `${KEY} Pagi`);
    assert.ok((await workforce.generateRecurringRosterShiftTemplates({}, transaction)).every((row) => row.name.startsWith('Kantor 24 Jam - ')));
    assert.ok(Array.isArray(await workforce.generateRecurringRosterLeaveRequests({ startDate: '2099-06-01', endDate: '2099-06-30' }, transaction)));

    const ids = [first.id, theirs.id];
    assert.equal((await workforce.createSwapRequestShiftAssignments({ ids }, transaction)).length, 2);
    const [[request], meta] = await workforce.createSwapRequestInsertShiftSwapRequests({ id: randomUUID(), employeeId: staff.id, requesterAssignmentId: first.id, targetAssignmentId: theirs.id, reason: 'IT' }, transaction);
    assert.deepEqual([request.status, meta.rowCount], ['pending', 1]);
    assert.deepEqual(await workforce.decideSwapRequestShiftAssignments({ assignmentId: first.id }, transaction), [{ user_id: null }]);
    assert.deepEqual(await workforce.statementEmployeeAssignments({ requesterAssignmentId: first.id, managerEmployeeId: colleague.id, employeeId: staff.id }, transaction), []);
    assert.deepEqual(await workforce.statementUpdateShiftAssignments({ firstId: first.id, secondId: theirs.id, firstShift: evening.id, secondShift: morning.id }, transaction), [[], { rowCount: 2 }]);
    const swapped = await workforce.statementShiftAssignments({ ids }, transaction);
    assert.deepEqual(swapped.map((row) => [row.id, row.shift_id]).sort(), [[first.id, morning.id], [theirs.id, evening.id]].sort());

    // Employee experience.
    assert.deepEqual(await experience.offsetEmployees2({ search: KEY, pattern: `%${KEY.toLowerCase()}%`, branchId: branch.id, status: null }, transaction), [{ total: 2 }], 'both fixture codes start with the key');
    const [contract] = await experience.createContract({ id: randomUUID(), employeeId: staff.id, contractType: 'pkwt', startDate: '2099-01-01', endDate: '2099-12-31', documentId: null, reminderDays: [60, 30, 7], notes: null, actorId: actor.id }, transaction);
    assert.deepEqual([contract.employee_id, contract.reminder_days], [staff.id, [60, 30, 7]]);
    const [listedContract] = await experience.contracts({ employeeId: staff.id }, transaction);
    assert.equal(listedContract.employeeName, 'IT Karyawan');
    assert.equal(typeof listedContract.daysUntilExpiry, 'number');
    assert.ok(Array.isArray(await experience.contractsExpiring({ days: 30 }, transaction)));
    assert.ok(Array.isArray(await experience.history({ employeeId: staff.id }, transaction)));
    assert.ok(Array.isArray(await experience.profileRequests({ status: null }, transaction)));
    const [ticket] = await experience.createServiceRequestInsertServiceRequests({ id: randomUUID(), employeeId: staff.id, category: 'it', subject: 'Laptop', description: 'Rusak' }, transaction);
    assert.deepEqual([ticket.priority, ticket.sla_hours], ['normal', 72]);
    assert.ok(new Date(ticket.due_at).getTime() > Date.now() + 71 * 3600000);
    const [assigned] = await experience.updateServiceRequestUpdateServiceRequests({ id: ticket.id, status: null, assignedTo: actor.id, resolution: null, priority: 'high', slaHours: 4 }, transaction);
    assert.deepEqual([assigned.priority, assigned.sla_hours, assigned.status], ['high', 4, 'open']);
    assert.ok(assigned.first_response_at instanceof Date, 'the first assignment stamps the first response');
    const [again] = await experience.updateServiceRequestUpdateServiceRequests({ id: ticket.id, status: 'resolved', assignedTo: null, resolution: 'Diganti', priority: null, slaHours: null }, transaction);
    assert.equal(again.first_response_at.getTime(), assigned.first_response_at.getTime(), 'the first response is stamped once');
    assert.equal((await experience.serviceRequests({ employeeId: staff.id, status: 'resolved' }, transaction))[0].employeeCode, staff.employeeCode);
    const [ack] = await experience.acknowledgePolicy({ id: randomUUID(), employeeId: staff.id, policyKey: KEY, version: 'v1' }, transaction);
    const [ack2] = await experience.acknowledgePolicy({ id: randomUUID(), employeeId: staff.id, policyKey: KEY, version: 'v1' }, transaction);
    assert.deepEqual([ack.policyKey, ack2.version], [KEY, 'v1']);
    await models.HREmployeeRecognition.create({ id: randomUUID(), fromEmployeeId: staff.id, toEmployeeId: colleague.id, title: 'IT Terima kasih', message: 'x', visibility: 'company' }, { transaction });
    const recognition = (await experience.recognitions({}, transaction)).find((row) => row.title === 'IT Terima kasih');
    assert.deepEqual([recognition.fromName, recognition.toName], ['IT Karyawan', 'IT Rekan']);

    // Payroll finance.
    const run = await models.HRPayrollRun.create({ id: randomUUID(), payrollMonth: '2092-01-01', rulesSnapshot: {}, status: 'draft' }, { transaction });
    const entry = { runId: run.id, journalId: null, preview: '{"lines":[]}', actorId: actor.id };
    assert.deepEqual(await finance.postInsertPayrollFinanceEntries({ id: randomUUID(), ...entry }, transaction), [[], { rowCount: 1 }]);
    await finance.postInsertPayrollFinanceEntries({ id: randomUUID(), ...entry, preview: '{"lines":[1]}' }, transaction);
    assert.deepEqual((await finance.journalReconciliationPayrollFinanceEntries({ runId: run.id }, transaction)).preview, { lines: [1] });
    assert.equal((await finance.listEntries(run.id)).length, 0, 'listEntries reads committed rows only');
    assert.deepEqual(await finance.postInsertPayrollLiabilitySettlements({ id: randomUUID(), runId: run.id, liabilityType: 'pph21', amount: '10.00' }, transaction), [[], { rowCount: 1 }]);
    assert.deepEqual(await finance.postInsertPayrollLiabilitySettlements({ id: randomUUID(), runId: run.id, liabilityType: 'pph21', amount: '99.00' }, transaction), [[], { rowCount: 0 }]);
    assert.equal((await finance.closePackagePayrollLiabilitySettlements({ runId: run.id }, transaction))[0].outstanding_amount, '10.00');
    const paid = await finance.setPaymentInsertPayrollPaymentStatus({ runId: run.id, employeeId: staff.id, status: 'paid', reference: 'TRF', note: null, actorId: actor.id }, transaction);
    assert.ok(paid.paid_at instanceof Date);
    assert.equal((await finance.setPaymentInsertPayrollPaymentStatus({ runId: run.id, employeeId: staff.id, status: 'failed', reference: 'TRF', note: 'tolak', actorId: actor.id }, transaction)).paid_at, null);
    assert.deepEqual(await finance.getCloseChecklistInsertPayrollCloseChecklists({ id: randomUUID(), month: '2092-01-01', tasks: '[]', actorId: actor.id }, transaction), [[], { rowCount: 1 }]);
    assert.deepEqual(await finance.getCloseChecklistInsertPayrollCloseChecklists({ id: randomUUID(), month: '2092-01-01', tasks: '[]', actorId: actor.id }, transaction), [[], { rowCount: 0 }]);
    assert.deepEqual(await finance.lockCloseChecklistPayrollRuns({ month: '2092-01-01' }, transaction), { id: run.id, status: 'draft', finance_status: 'posted' });
    assert.ok(Array.isArray(await finance.listBankReconciliationLines({ reconciliationId: randomUUID() }, transaction)));

    // Core HRIS: loans, expense policies and tiers, payout duplicates.
    const loan = await models.HREmployeeLoan.create({ id: randomUUID(), employeeId: staff.id, principal: 100, balance: 100, installmentAmount: 50, startMonth: '2092-01-01', reason: 'IT', status: 'active' }, { transaction });
    assert.deepEqual(await hris.statementInsertEmployeeLoanPayments({ id: randomUUID(), loanId: loan.id, runId: run.id, amount: 50 }, transaction), [[], { rowCount: 1 }]);
    assert.deepEqual(await hris.statementInsertEmployeeLoanPayments({ id: randomUUID(), loanId: loan.id, runId: run.id, amount: 50 }, transaction), [[], { rowCount: 0 }]);
    await hris.statementUpdateEmployeeLoans({ id: loan.id, balance: '0.00' }, transaction);
    await loan.reload({ transaction });
    assert.equal(loan.status, 'paid');
    await models.HRExpensePolicy.create({ id: randomUUID(), category: KEY, maxAmount: 100, effectiveFrom: '2090-01-01', active: true }, { transaction });
    const specific = await models.HRExpensePolicy.create({ id: randomUUID(), category: KEY, department: 'IT', maxAmount: 200, effectiveFrom: '2090-01-01', active: true }, { transaction });
    assert.equal((await hris.createExpenseClaimExpensePolicies({ category: KEY, expenseDate: '2092-01-10', department: 'IT', jobTitle: 'Staf' }, transaction)).id, specific.id);
    assert.equal(Number((await hris.statementExpenseClaims({ employeeId: staff.id, category: KEY, monthStart: '2092-01-01' }, transaction)).amount), 0);
    assert.ok(Array.isArray(await hris.statementExpenseApprovalTiers({ amount: 50 }, transaction)));
    assert.deepEqual(await hris.savePayoutAccountEmployeePayoutAccounts({ fingerprint: KEY, employeeId: staff.id }, transaction), []);
    assert.deepEqual(await hris.statementEmployeePayoutAccounts({ fingerprint: KEY, employeeId: staff.id }, transaction), []);
  });
});
