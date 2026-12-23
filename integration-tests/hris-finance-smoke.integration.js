import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { createUser, deleteFixtures, mockAuthentication, startApp } from './helpers.js';

await mockAuthentication();
const app = await startApp('/hris', '../src/routes/hris-routes.js');
const run = randomUUID();
const range = 'from=2026-01-01&to=2026-12-31';
/** Read endpoints served by the HRIS finance and financial operations services. */
const READS = [
  '/payroll/finance/settings', '/payroll/finance/entries', `/payroll/runs/${run}/journal-preview`, `/payroll/runs/${run}/finance-audit`,
  `/payroll/runs/${run}/journal-reconciliation`, `/payroll/runs/${run}/close-package`, `/payroll/runs/${run}/finance-audit.csv`,
  `/payroll/runs/${run}/anomalies`, '/payroll/corrections', `/payroll/runs/${run}/payments`, `/payroll/runs/${run}/bank-reconciliations`,
  '/payroll/finance/period-comparison?from=2026-01-01&to=2026-02-01', '/payroll/close-checklist?month=2026-11-01', '/workforce/budgets',
  `/workforce/budget-actuals?${range}`, '/compensation-changes', `/employees/${run}/compensation-history`, '/payroll/duplicate-payout-accounts',
  '/payroll/liabilities', '/payroll/liabilities/forecast', '/payroll/period-reopen-requests', `/analytics/labor-cost?${range}`,
  `/analytics/shift-coverage?${range}`, `/analytics/shift-budget-warnings?${range}`, `/analytics/turnover?${range}`, `/analytics/recruitment?${range}`,
  `/analytics/training-cost?${range}`, `/analytics/training-kpi-impact?${range}`, `/analytics/overtime-patterns?${range}`, '/payroll/cost-forecast',
  '/analytics/expiring-documents', `/analytics/expenses?${range}`, '/expense-policies', '/expense-approval-tiers', '/travel-advances',
  '/travel-policies', '/employee-loans', '/benefit-plans', '/employee-benefits', '/benefit-invoices', '/tax-documents'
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

test('every HRIS finance read endpoint answers without a server error', async () => {
  const statuses = {};
  for (const path of READS) statuses[path] = (await app.call('GET', `/hris${path}`, { user: admin })).status;
  console.log(JSON.stringify(statuses));
  assert.deepEqual(Object.entries(statuses).filter(([, status]) => status >= 500), []);
});
