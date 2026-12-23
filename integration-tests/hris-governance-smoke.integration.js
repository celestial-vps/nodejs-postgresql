import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/hris-governance', '../src/routes/hris-governance-routes.js');
const some = randomUUID();
/** Every read endpoint, with the query parameters it needs. */
const READS = [
  '/records?type=suggestion', '/surveys/open', '/internal-form-templates', '/assets', '/organization/overview',
  '/organization/snapshots', '/recruitment/analytics', `/candidates/${some}/assessments`, `/candidates/${some}/references`,
  `/recruitment/openings/${some}/internal-candidates`, '/recruitment/internal-interests', '/performance/cycles',
  '/performance/goals', '/surveys', `/surveys/${some}/summary`, '/service-sla', '/safety/incidents', '/safety/incidents?status=open',
  '/health-checks', '/certifications', '/training-reimbursements', '/job-catalog', '/competency-gaps', '/work-patterns',
  `/employees/${some}/work-patterns`, '/work-calendar?from=2026-01-01&to=2026-12-31', '/attendance-adjustments?status=all',
  '/team-leave-blocks?from=2026-01-01&to=2026-12-31', '/leave-carryover-rules', '/analytics', '/audit', '/temporary-access'
];
let admin;

before(async () => {
  await deleteFixtures();
  admin = await createUser('admin');
});
after(async () => {
  await sequelize.query("DELETE FROM hr_governance_audit WHERE actor_id IN (SELECT id FROM users WHERE email LIKE '%@example.test')");
  await deleteFixtures();
  await app.close();
  await sequelize.close();
});

test('every HRIS governance read endpoint answers without a server error', async () => {
  const failures = [];
  for (const path of READS) {
    const response = await app.call('GET', `/hris-governance${path}`, { user: admin });
    if (response.status >= 500) failures.push(`${path} -> ${response.status}`);
  }
  assert.deepEqual(failures, []);
});
