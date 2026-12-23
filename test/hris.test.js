import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { calculateAnnualPph21, calculatePayrollLine } from '../src/services/hris-payroll-calculator.js';
import { createHrisService } from '../src/services/hris-service.js';
import { createHrisDocumentStorage } from '../src/services/hris-document-storage.js';
import { HREmployeePayoutAccount as PayoutAccountModel, HRPayoutAccountHistory } from '../src/config/models.js';

const taxRules = {
  bpjsHealthEmployeeRate: 0.01,
  bpjsHealthEmployerRate: 0.04,
  bpjsHealthWageCap: 12000000,
  bpjsJhtEmployeeRate: 0.02,
  bpjsJhtEmployerRate: 0.037,
  bpjsJpEmployeeRate: 0.01,
  bpjsJpEmployerRate: 0.02,
  bpjsJpWageCap: 10000000,
  bpjsJkkEmployerRate: 0.0024,
  bpjsJkmEmployerRate: 0.003,
  pph21PtkpByStatus: { TK0: 54000000 },
  pph21Brackets: [
    { upTo: 60000000, rate: 0.05 },
    { upTo: 250000000, rate: 0.15 },
    { upTo: 500000000, rate: 0.25 },
    { upTo: 5000000000, rate: 0.3 },
    { upTo: null, rate: 0.35 }
  ]
};

const employee = {
  id: 'employee-1',
  monthlyBaseSalary: '10000000.00',
  monthlyFixedAllowance: '0.00',
  taxStatus: 'TK0',
  bpjsHealthMember: true,
  bpjsEmploymentMember: true,
  bpjsWorkRiskClass: 1
};

test('annualized progressive PPh 21 applies PTKP and marginal brackets', () => {
  assert.equal(calculateAnnualPph21(100000000, 'TK0', taxRules), 2300000);
  assert.equal(calculateAnnualPph21(54000000, 'TK0', taxRules), 0);
});

test('payroll calculation applies employee BPJS deductions and employer contributions', () => {
  const line = calculatePayrollLine({
    employee,
    payrollMonth: '2026-11-01',
    rules: taxRules
  });

  assert.equal(line.bpjsHealthEmployee, 100000);
  assert.equal(line.bpjsJhtEmployee, 200000);
  assert.equal(line.bpjsJpEmployee, 100000);
  assert.equal(line.bpjsEmployerTotal, 1024000);
  assert.equal(line.pph21, 235000);
  assert.equal(line.netPay, 9365000);
});

test('payroll components affect taxable pay, BPJS base, gross and net pay by configuration', () => {
  const line = calculatePayrollLine({
    employee,
    payrollMonth: '2026-11-01',
    rules: taxRules,
    components: [
      { id: 'allowance-1', name: 'Tunjangan jabatan', componentType: 'earning', amount: 1000000, taxable: true, includedInBpjsBase: true },
      { id: 'allowance-2', name: 'Reimburse tetap', componentType: 'earning', amount: 500000, taxable: false, includedInBpjsBase: false },
      { id: 'deduction-1', name: 'Potongan koperasi', componentType: 'deduction', amount: 250000, taxable: false, includedInBpjsBase: false }
    ]
  });

  assert.equal(line.bpjsHealthEmployee, 110000);
  assert.equal(line.bpjsJpEmployee, 100000);
  assert.equal(line.grossPay, 11500000);
  assert.equal(line.otherDeduction, 250000);
  assert.equal(line.netPay, 10468000);
  assert.deepEqual(line.payrollComponents.map(({ name }) => name), [
    'Tunjangan jabatan', 'Reimburse tetap', 'Potongan koperasi'
  ]);
});

test('December payroll reconciles annual PPh 21 against previous withholding', () => {
  const monthlyTaxable = 9200000;
  const annualTax = calculateAnnualPph21(monthlyTaxable * 12, 'TK0', taxRules);
  const line = calculatePayrollLine({
    employee,
    payrollMonth: '2026-12-01',
    yearToDateTaxableIncome: monthlyTaxable * 11,
    yearToDatePph21: Math.round(annualTax / 12) * 11,
    rules: taxRules
  });

  assert.equal(line.pph21, annualTax - Math.round(annualTax / 12) * 11);
});

test('self-service check-in records late status using assigned shift grace time', async () => {
  let created;
  const service = createHrisService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    idGenerator: () => 'attendance-1',
    models: {
      HREmployee: { findOne: async () => ({ id: 'employee-1', status: 'active' }) },
      HRShiftAssignment: {
        findOne: async () => ({
          id: 'assignment-1',
          shift: { startTime: '09:00:00', graceMinutes: 10 }
        })
      },
      HRAttendanceRecord: {
        findOne: async () => null,
        create: async (values) => {
          created = values;
          return values;
        }
      }
    }
  });

  const result = await service.checkIn('user-1', new Date('2026-12-06T02:11:00.000Z'));
  assert.equal(result.status, 'late');
  assert.equal(created.employeeId, 'employee-1');
  assert.equal(created.attendanceDate, '2026-12-06');
});

test('payroll preparer cannot approve their own payroll run', async () => {
  const run = {
    id: 'run-1',
    status: 'draft',
    preparedBy: 'admin-1',
    async update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const service = createHrisService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    models: { HRPayrollRun: { findByPk: async () => run } }
  });

  await assert.rejects(service.approvePayrollRun('run-1', 'admin-1'), { code: 'HR_SELF_APPROVAL' });
  assert.equal(run.status, 'draft');
});

test('candidate pipeline updates persist stages and report missing candidates', async () => {
  const candidate = {
    id: 'candidate-1',
    stage: 'applied',
    async update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const service = createHrisService({
    models: {
      HRCandidate: {
        findByPk: async (id) => id === candidate.id ? candidate : null
      }
    }
  });

  const updated = await service.updateCandidate(candidate.id, { stage: 'interview' });
  assert.equal(updated.stage, 'interview');
  await assert.rejects(service.updateCandidate('missing', { stage: 'rejected' }), {
    code: 'HR_CANDIDATE_NOT_FOUND'
  });
});

test('completing an onboarding task records completion time and reopening clears it', async () => {
  const task = {
    id: 'task-1',
    status: 'pending',
    completedAt: null,
    async update(values) {
      Object.assign(this, values);
      return this;
    }
  };
  const service = createHrisService({
    models: {
      HRLifecycleTask: { findByPk: async () => task }
    }
  });

  await service.updateLifecycleTask(task.id, { status: 'completed' });
  assert.equal(task.status, 'completed');
  assert.ok(task.completedAt instanceof Date);
  await service.updateLifecycleTask(task.id, { status: 'in_progress' });
  assert.equal(task.completedAt, null);
});

test('annual leave balance subtracts approved leave from employee quota', async () => {
  const service = createHrisService({
    models: {
      HREmployee: {
        findAll: async () => [{
          id: 'employee-1',
          employeeCode: 'EMP-1',
          fullName: 'Test Employee',
          department: 'Store',
          annualLeaveDays: '12'
        }]
      },
      HRLeavePolicy: {
        findAll: async () => [{
          id: 'policy-1',
          code: 'ANNUAL',
          name: 'Cuti Tahunan',
          annualQuotaDays: '12'
        }]
      },
      HRLeaveRequest: {
        findAll: async () => [{ employeeId: 'employee-1', policyId: 'policy-1', requestedDays: '3' }]
      }
    }
  });

  const [balance] = await service.getLeaveBalances({ year: 2026 });
  assert.equal(balance.policies[0].quota, 12);
  assert.equal(balance.policies[0].used, 3);
  assert.equal(balance.policies[0].remaining, 9);
});

test('HR document storage accepts only verified file signatures and keeps keys private', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hris-document-test-'));
  const stagingDirectory = join(directory, '.staging');
  const stagingPath = join(stagingDirectory, 'upload.upload');
  const storage = createHrisDocumentStorage({
    directory,
    idGenerator: () => '550e8400-e29b-41d4-a716-446655440030'
  });
  try {
    const pdf = Buffer.from('%PDF-1.7\nprivate test document');
    await import('node:fs/promises').then(({ mkdir }) => mkdir(stagingDirectory, { recursive: true }));
    await writeFile(stagingPath, pdf);
    const saved = await storage.persistUpload({
      path: stagingPath,
      mimetype: 'application/pdf',
      originalname: '..\\private.pdf',
      size: pdf.length
    });
    assert.equal(saved.originalFileName, 'private.pdf');
    assert.deepEqual(await readFile(storage.resolvePath(saved.storageKey)), pdf);
    assert.throws(() => storage.resolvePath('..\\outside'), { code: 'HR_DOCUMENT_FILE_NOT_FOUND' });
    await storage.remove(saved.storageKey);

    await writeFile(stagingPath, Buffer.from('not a PDF'));
    await assert.rejects(storage.persistUpload({
      path: stagingPath,
      mimetype: 'application/pdf',
      originalname: 'fake.pdf',
      size: 9
    }), { code: 'INVALID_HR_DOCUMENT_CONTENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('payout account numbers are encrypted at rest and masked in the response', async (t) => {
  const previousKey = process.env.HR_BANK_ACCOUNT_ENCRYPTION_KEY;
  process.env.HR_BANK_ACCOUNT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  let stored;
  let storedInTransaction;
  const history = t.mock.method(HRPayoutAccountHistory, 'create', async (values) => values);
  // No other employee uses the same bank account.
  t.mock.method(PayoutAccountModel, 'findAll', async () => []);
  const service = createHrisService({
    db: { query: async () => [], transaction: async (work) => work('tx-1') },
    models: {
      HREmployee: { findByPk: async () => ({ id: 'employee-1' }) },
      HREmployeePayoutAccount: {
        findByPk: async () => null,
        findOrCreate: async ({ defaults, transaction }) => {
          stored = defaults;
          storedInTransaction = transaction;
          return [defaults, true];
        }
      }
    }
  });

  try {
    const result = await service.savePayoutAccount('employee-1', {
      bankName: 'Bank',
      accountHolder: 'Test Employee',
      accountNumber: '1234567890'
    }, 'admin-1');
    assert.equal(result.accountNumberMasked, '••••7890');
    assert.equal('accountNumber' in result, false);
    assert.notEqual(stored.encryptedAccountNumber, '1234567890');
    assert.ok(stored.encryptionIv);
    assert.ok(stored.encryptionTag);
    assert.equal(storedInTransaction, 'tx-1', 'the account and its history are written in one transaction');
    assert.equal(history.mock.callCount(), 1);
    assert.equal(history.mock.calls[0].arguments[1].transaction, 'tx-1');
    assert.equal(history.mock.calls[0].arguments[0].maskedNumber, '****7890');
  } finally {
    if (previousKey === undefined) delete process.env.HR_BANK_ACCOUNT_ENCRYPTION_KEY;
    else process.env.HR_BANK_ACCOUNT_ENCRYPTION_KEY = previousKey;
  }
});
