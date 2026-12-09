import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildScheduledReportCsv,
  createScheduledCustomReportCron,
  getScheduledReportPeriod
} from '../src/services/scheduled-custom-report-cron.js';
import { createScheduledCustomReportService } from '../src/services/scheduled-custom-report-service.js';

function parseCsvRow(row) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < row.length; index += 1) {
    const character = row[index];
    if (quoted && character === '"' && row[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ',' && !quoted) {
      cells.push(value);
      value = '';
    } else {
      value += character;
    }
  }
  cells.push(value);
  return cells;
}

test('scheduled reports use the previous complete calendar period', () => {
  assert.deepEqual(getScheduledReportPeriod('daily', '2026-03-05'), {
    from: '2026-03-04',
    to: '2026-03-04',
    key: 'daily:2026-03-04'
  });
  assert.deepEqual(getScheduledReportPeriod('weekly', '2026-03-05'), {
    from: '2026-02-23',
    to: '2026-03-01',
    key: 'weekly:2026-02-23:2026-03-01'
  });
  assert.deepEqual(getScheduledReportPeriod('monthly', '2026-03-05'), {
    from: '2026-02-01',
    to: '2026-02-28',
    key: 'monthly:2026-02-01:2026-02-28'
  });
});

test('scheduled report CSV quotes embedded commas and quotes', async () => {
  const csv = await buildScheduledReportCsv(
    { reportTypes: ['sales'] },
    { from: '2026-03-04', to: '2026-03-04' },
    { reportSales: async () => ({ totalRevenue: 120, data: [{ customerName: 'Doe, "Jane"' }] }) }
  );

  const [type, from, to, , dataJson] = parseCsvRow(csv.split('\r\n')[1]);
  assert.deepEqual([type, from, to], ['sales', '2026-03-04', '2026-03-04']);
  assert.deepEqual(JSON.parse(dataJson), { customerName: 'Doe, "Jane"' });
});

test('scheduled report sends once per period and records successful delivery', async () => {
  const sentMessages = [];
  const report = {
    id: 'report-1',
    name: 'Daily sales',
    recipientEmail: 'owner@example.test',
    reportTypes: ['sales'],
    frequency: 'daily',
    sendHour: 8,
    sendMinute: 0,
    timezone: 'Asia/Jakarta',
    active: true,
    lastRunPeriod: null,
    async update(values) {
      Object.assign(this, values);
    }
  };
  const model = {
    async findByPk() {
      return report;
    },
    async update(values) {
      Object.assign(report, values);
    }
  };
  const cron = createScheduledCustomReportCron({
    mailer: { async sendMail(message) { sentMessages.push(message); } },
    reportModel: model,
    db: { LOCK: { UPDATE: 'UPDATE' }, async transaction(callback) { return callback({ LOCK: this.LOCK }); } },
    reportProvider: { async reportSales() { return { totalRevenue: 120, data: [] }; } },
    clock: () => new Date('2026-03-05T02:00:00.000Z'),
    log: { error() {} },
    sender: 'reports@example.test'
  });

  assert.deepEqual(await cron.runReport(report), { sent: true, period: 'daily:2026-03-04' });
  assert.deepEqual(await cron.runReport(report), { sent: false, skipped: true });
  assert.equal(sentMessages.length, 1);
  assert.equal(report.lastRunPeriod, 'daily:2026-03-04');
  assert.equal(report.lastRunAt.toISOString(), '2026-03-05T02:00:00.000Z');
});

test('creating a schedule requires configured SMTP', async () => {
  const service = createScheduledCustomReportService({ smtpConfigured: false });

  await assert.rejects(
    service.create({ name: 'Daily', reportTypes: ['sales'] }, 'user-1'),
    { code: 'REPORT_EMAIL_NOT_CONFIGURED', status: 503 }
  );
});
