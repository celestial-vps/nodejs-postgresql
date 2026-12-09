import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccountingCloseChecklistService } from '../src/services/accounting-close-checklist-service.js';

function createHarness() {
  const checklistRows = new Map();
  const taskRows = new Map();
  const checklistModel = {
    findOne: async ({ where }) => [...checklistRows.values()].find((row) =>
      row.startDate === where.startDate && row.endDate === where.endDate) ?? null,
    findByPk: async (id) => checklistRows.get(id) ?? null,
    create: async (values) => {
      const row = {
        ...values,
        status: 'open',
        createdAt: '2026-12-09T00:00:00.000Z',
        update: async (changes) => Object.assign(row, changes),
        get: () => ({ ...row })
      };
      checklistRows.set(row.id, row);
      return row;
    },
    update: async (changes, { where }) => {
      Object.assign(checklistRows.get(where.id), changes);
    }
  };
  const taskModel = {
    bulkCreate: async (values) => {
      for (const value of values) {
        const row = {
          ...value,
          ownerId: null,
          completedBy: null,
          completedAt: null,
          completionNote: null,
          reviewedBy: null,
          reviewedAt: null,
          reviewNote: null,
          update: async (changes) => Object.assign(row, changes),
          get: () => ({ ...row })
        };
        taskRows.set(row.id, row);
      }
    },
    findAll: async ({ where, attributes, raw }) => {
      const rows = [...taskRows.values()]
        .filter((task) => task.checklistId === where.checklistId)
        .sort((a, b) => a.position - b.position);
      return raw ? rows.map((task) => ({ status: task.status })) : rows;
    },
    findOne: async ({ where }) => [...taskRows.values()].find((task) =>
      task.id === where.id && task.checklistId === where.checklistId) ?? null
  };
  const service = createAccountingCloseChecklistService({
    db: { transaction: (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
    checklistModel,
    taskModel
  });
  return { service, checklistRows, taskRows };
}

test('creates an idempotent monthly checklist with the standard close tasks', async () => {
  const harness = createHarness();
  const input = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const first = await harness.service.create(input, 'owner-1');
  const repeated = await harness.service.create(input, 'owner-2');

  assert.equal(first.id, repeated.id);
  assert.equal(first.tasks.length, 7);
  assert.equal(first.tasks[0].taskCode, 'cash-bank');
  assert.equal(first.status, 'open');
});

test('requires a different user to approve a completed task before the checklist is ready', async () => {
  const harness = createHarness();
  const checklist = await harness.service.create({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  }, 'owner-1');
  const task = checklist.tasks[0];
  await harness.service.completeTask(checklist.id, task.id, { note: 'Sudah dicocokkan' }, 'owner-1');

  await assert.rejects(
    harness.service.reviewTask(checklist.id, task.id, { decision: 'approve' }, 'owner-1'),
    { code: 'ACCOUNTING_CLOSE_SELF_REVIEW' }
  );
  const reviewed = await harness.service.reviewTask(
    checklist.id,
    task.id,
    { decision: 'approve' },
    'reviewer-1'
  );

  assert.equal(reviewed.tasks[0].status, 'approved');
  assert.equal(reviewed.status, 'open');
  assert.equal(harness.checklistRows.get(checklist.id).status, 'open');
});

test('returns a rejected task to the owner for completion again', async () => {
  const harness = createHarness();
  const checklist = await harness.service.create({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  }, 'owner-1');
  const task = checklist.tasks[0];
  await harness.service.completeTask(checklist.id, task.id, { note: 'Draft' }, 'owner-1');
  await harness.service.reviewTask(
    checklist.id,
    task.id,
    { decision: 'reject', note: 'Lampirkan saldo bank' },
    'reviewer-1'
  );
  const corrected = await harness.service.completeTask(
    checklist.id,
    task.id,
    { note: 'Sudah dilampirkan' },
    'owner-1'
  );

  assert.equal(corrected.tasks[0].status, 'completed');
  assert.equal(corrected.tasks[0].reviewNote, null);
});

test('marks the checklist ready only after every task has a separate approval', async () => {
  const harness = createHarness();
  const checklist = await harness.service.create({
    startDate: '2026-11-01',
    endDate: '2026-11-30'
  }, 'owner-1');
  let updated = checklist;

  for (const task of checklist.tasks) {
    updated = await harness.service.completeTask(
      checklist.id,
      task.id,
      { note: 'Selesai' },
      'owner-1'
    );
    updated = await harness.service.reviewTask(
      checklist.id,
      task.id,
      { decision: 'approve' },
      'reviewer-1'
    );
  }

  assert.equal(updated.status, 'ready');
});
