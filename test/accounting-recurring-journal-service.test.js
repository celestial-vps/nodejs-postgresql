import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://pos:pos@127.0.0.1:5432/pos_test';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.KAFKA_BROKERS = '127.0.0.1:9092';
process.env.JWT_ACCESS_SECRET = 'test-secret-that-is-long-enough-for-jwt-signing';
process.env.MFA_ENCRYPTION_KEY = Buffer.from('test-mfa-encryption-key-32bytes!').toString('base64');

const { createAccountingRecurringJournalService, dueRecurringJournalPeriods } = await import('../src/services/accounting-recurring-journal-service.js');
const { requestSchemas } = await import('../src/dto/request-schemas.js');

test('recurring journal schema enforces a monthly day and balanced journal lines', () => {
  const valid = {
    name: 'Rent accrual',
    description: 'Monthly office rent',
    startDate: '2026-01-01',
    endDate: null,
    dayOfMonth: 1,
    lines: [
      { accountId: '00000000-0000-4000-8000-000000000001', debit: '100.00', credit: '0' },
      { accountId: '00000000-0000-4000-8000-000000000002', debit: '0', credit: '100.00' }
    ]
  };
  assert.equal(requestSchemas.accountingRecurringJournalCreate.validate(valid).error, undefined);
  assert.ok(requestSchemas.accountingRecurringJournalCreate.validate({
    ...valid,
    dayOfMonth: 31
  }).error);
  assert.ok(requestSchemas.accountingRecurringJournalCreate.validate({
    ...valid,
    lines: valid.lines.map((line, index) => index ? line : { ...line, debit: '120.00' })
  }).error);
});

test('monthly recurring journal periods honor start, end, and as-of dates', () => {
  const template = {
    startDate: '2026-01-15',
    endDate: '2026-03-20',
    dayOfMonth: 15
  };
  assert.deepEqual(dueRecurringJournalPeriods(template, '2026-03-15'), [
    '2026-01-15',
    '2026-02-15',
    '2026-03-15'
  ]);
  assert.deepEqual(dueRecurringJournalPeriods(template, '2026-01-14'), []);
  assert.deepEqual(dueRecurringJournalPeriods(template, '2026-04-15'), [
    '2026-01-15',
    '2026-02-15',
    '2026-03-15'
  ]);
});

test('processing recurring journals is idempotent and recovers a journal written before its run status', async () => {
  const template = {
    id: 'template-1',
    name: 'Monthly rent',
    description: 'Rent accrual',
    startDate: '2026-01-01',
    endDate: '2026-02-28',
    dayOfMonth: 1,
    lines: [
      { accountId: 'expense', debit: '100.00', credit: '0' },
      { accountId: 'payable', debit: '0', credit: '100.00' }
    ],
    createdBy: 'admin-1'
  };
  const runs = new Map();
  const journals = new Map();
  const templateModel = { async findAll() { return [template]; } };
  const runModel = {
    async findOrCreate({ where, defaults }) {
      const key = `${where.templateId}:${where.periodDate}`;
      if (runs.has(key)) return [runs.get(key), false];
      const run = {
        ...defaults,
        async update(values) { Object.assign(this, values); }
      };
      runs.set(key, run);
      return [run, true];
    }
  };
  const journalModel = {
    async findOne({ where }) {
      const journal = journals.get(where.sourceId);
      return journal ? { id: journal.id } : null;
    }
  };
  let created = 0;
  let simulatePostCommitFailure = true;
  const accounting = {
    async createJournal(input) {
      created += 1;
      const journal = { id: `journal-${created}` };
      journals.set(input.sourceId, journal);
      if (simulatePostCommitFailure) {
        simulatePostCommitFailure = false;
        throw new Error('simulated interruption after journal commit');
      }
      return journal;
    }
  };
  const service = createAccountingRecurringJournalService({
    templateModel,
    runModel,
    journalModel,
    accounting,
    idGenerator: () => `run-${runs.size + 1}`
  });

  const first = await service.processDue('2026-02-01');
  assert.equal(first.posted.length, 1);
  assert.equal(first.skipped.length, 1);
  assert.equal(created, 2);

  const second = await service.processDue('2026-02-01');
  assert.equal(second.posted.length, 0);
  assert.equal(second.skipped.length, 2);
  assert.equal(created, 2);
});

test('recurring journal process rejects invalid dates', async () => {
  const service = createAccountingRecurringJournalService({
    templateModel: { async findAll() { return []; } }
  });
  await assert.rejects(() => service.processDue('2026-02-30'), { code: 'INVALID_RUN_DATE' });
});
