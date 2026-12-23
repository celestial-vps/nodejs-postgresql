// Runs the HRIS governance reports (raw SQL rewritten as model queries plus JS aggregation) against the migrated schema.
// Everything happens in one transaction that is rolled back.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  HRCompetency, HREmployee, HREmployeeAssignment, HREmployeeCompetency, HRJobOpening, HRPosition, HRPositionCompetency, HRServiceRequest
} from '../src/config/models.js';
import { HrisGovernanceRepository } from '../src/repositories/hris-governance-repository.js';
import { createUser, deleteFixtures } from './helpers.js';

const KEY = `IT${randomUUID().slice(0, 6)}`;
const rollback = Object.assign(new Error('rollback'), { rollback: true });
const inRolledBackTransaction = (work) => sequelize.transaction(async (transaction) => { await work(transaction); throw rollback; })
  .catch((error) => { if (!error.rollback) throw error; });

after(async () => {
  await deleteFixtures();
  await sequelize.close();
});

test('HRIS governance reports: competency gaps, spans, depth, internal candidates, templates and SLA flags', async () => {
  const repository = new HrisGovernanceRepository();
  const actor = await createUser('admin');
  await inRolledBackTransaction(async (transaction) => {
    const options = { transaction };
    const orgUnitId = randomUUID();
    await sequelize.query('INSERT INTO hr_org_units(id,code,name) VALUES (:id,:code,:name)', { replacements: { id: orgUnitId, code: KEY, name: 'IT Unit' }, transaction });
    const position = await HRPosition.create({ id: randomUUID(), code: KEY, title: `IT Analis ${KEY}` }, options);
    const competency = await HRCompetency.create({ id: randomUUID(), code: KEY, name: `IT Analitik ${KEY}` }, options);
    await HRPositionCompetency.create({ positionId: position.id, competencyId: competency.id, requiredLevel: 3 }, options);
    const employee = (name) => HREmployee.create({
      id: randomUUID(), employeeCode: `${KEY}-${name}`, fullName: `IT ${name}`, department: KEY, jobTitle: 'Staf', hireDate: '2024-01-01'
    }, options);
    const [boss, senior, junior] = [await employee('Atasan'), await employee('Senior'), await employee('Junior')];
    const assign = (staff, managerEmployeeId) => HREmployeeAssignment.create({
      id: randomUUID(), employeeId: staff.id, orgUnitId, positionId: position.id, managerEmployeeId, effectiveFrom: '2020-01-01'
    }, options);
    await assign(boss, null);
    await assign(senior, boss.id);
    await assign(junior, senior.id);
    await HREmployeeCompetency.create({ id: randomUUID(), employeeId: senior.id, competencyId: competency.id, assessedLevel: 3 }, options);
    await HREmployeeCompetency.create({ id: randomUUID(), employeeId: junior.id, competencyId: competency.id, assessedLevel: 1 }, options);

    const gaps = (await repository.competencyGaps({}, transaction)).filter((row) => row.competency === competency.name);
    assert.deepEqual(gaps.map((row) => [row.employee_code, row.assessed_level, row.gap]), [[boss.employeeCode, null, 3], [junior.employeeCode, 1, 2]]);

    const spans = (await repository.listManagerSpans({}, transaction)).filter((row) => row.employee_code.startsWith(KEY));
    assert.deepEqual(spans.map((row) => [row.employee_code, row.direct_reports]).sort(), [[boss.employeeCode, 1], [senior.employeeCode, 1]]);
    const [depth] = await repository.organizationDepth({}, transaction);
    assert.ok(depth.max_layers >= 2, 'boss -> senior -> junior is two levels deep');
    assert.match(depth.avg_layers, /^\d+\.\d{2}$/);

    const snapshot = await repository.currentOrganizationSnapshot({}, transaction);
    assert.equal(snapshot.find((row) => row.id === junior.id).manager_employee_id, senior.id);
    const [catalogPosition] = (await repository.jobCatalogPositions({}, transaction)).filter((row) => row.id === position.id);
    assert.deepEqual(catalogPosition.competencies, [{ id: competency.id, name: competency.name, requiredLevel: 3 }]);

    const opening = await HRJobOpening.create({ title: `it analis ${KEY.toLowerCase()}`, department: KEY, description: 'x', openingDate: '2026-12-01' }, options);
    const candidates = await repository.internalCandidates({ openingId: opening.id }, transaction);
    assert.deepEqual(candidates.map((row) => [row.employee_code, row.required_competencies, row.matched_competencies, row.match_percent]),
      [[senior.employeeCode, 1, 1, '100.0'], [boss.employeeCode, 1, 0, '0.0'], [junior.employeeCode, 1, 0, '0.0']]);
    assert.equal(candidates[0].current_position, position.title);

    await repository.createInternalFormTemplate({ id: randomUUID(), code: KEY, title: 'Formulir A', formSchema: '{"a":1}', steps: '[]', actorId: actor.id }, transaction);
    const [template] = await repository.createInternalFormTemplate({ id: randomUUID(), code: KEY, title: 'Formulir B', formSchema: '{"b":2}', steps: '["hr"]', actorId: actor.id }, transaction);
    assert.deepEqual([template.title, template.version, template.form_schema, template.approval_steps, template.created_by], ['Formulir B', 2, { b: 2 }, ['hr'], actor.id]);

    const request = await HRServiceRequest.create({
      id: randomUUID(), employeeId: junior.id, category: 'payroll', subject: KEY, description: 'x', priority: 'urgent', slaHours: 1,
      dueAt: new Date(Date.now() - 3600000), createdAt: new Date(Date.now() - 7200000)
    }, options);
    const sla = (await repository.serviceSlaDashboard({}, transaction)).find((row) => row.id === request.id);
    assert.deepEqual([sla.breached, sla.response_breached, sla.priority], [true, true, 'urgent']);

    const [completeness] = await repository.profileCompleteness({}, transaction);
    assert.ok(completeness.incomplete >= 3 && completeness.total >= completeness.incomplete, 'employees without email/phone count as incomplete');
  });
});
