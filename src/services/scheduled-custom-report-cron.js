import { createTransport } from 'nodemailer';
import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { erpService } from './erp-service.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { ScheduledCustomReportCronDataRepository } from '../repositories/scheduled-custom-report-cron-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ScheduledCustomReportCronDataRepository();

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const addDays = (date, count) => {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
};

function localParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
    weekday: WEEKDAYS.indexOf(values.weekday)
  };
}

export function getScheduledReportPeriod(frequency, localDate) {
  if (frequency === 'daily') {
    const date = addDays(localDate, -1);
    return { from: date, to: date, key: `daily:${date}` };
  }
  if (frequency === 'weekly') {
    const currentDay = new Date(`${localDate}T00:00:00.000Z`).getUTCDay();
    const daysSinceMonday = (currentDay + 6) % 7;
    const to = addDays(localDate, -daysSinceMonday - 1);
    const from = addDays(to, -6);
    return { from, to, key: `weekly:${from}:${to}` };
  }
  const firstOfCurrentMonth = `${localDate.slice(0, 7)}-01`;
  const to = addDays(firstOfCurrentMonth, -1);
  const from = `${to.slice(0, 7)}-01`;
  return { from, to, key: `monthly:${from}:${to}` };
}

function isDue(report, date) {
  const local = localParts(date, report.timezone);
  const pastSendTime = local.hour > report.sendHour ||
    (local.hour === report.sendHour && local.minute >= report.sendMinute);
  if (!pastSendTime) return false;
  if (report.frequency === 'weekly') {
    const currentDay = (local.weekday + 6) % 7;
    const scheduledDay = (report.weekday + 6) % 7;
    return currentDay >= scheduledDay;
  }
  if (report.frequency === 'monthly') return Number(local.date.slice(-2)) >= report.dayOfMonth;
  return true;
}

async function loadReportData(reportType, period, reportProvider, branchId = null) {
  const range = branchId ? { ...period, branchIds: [branchId] } : period;
  if (reportType === 'sales') return reportProvider.reportSales(range);
  if (reportType === 'purchases') return reportProvider.reportPurchases(range);
  if (reportType === 'profit_loss') return reportProvider.reportProfitLoss(range);
  if (reportType === 'raw_materials') return reportProvider.reportRawMaterials(branchId ? [branchId] : null);
  if (reportType === 'equipment') return reportProvider.reportEquipment(branchId ? [branchId] : null);
  throw new Error(`Unsupported scheduled report type: ${reportType}`);
}

function escapeCsv(value) {
  const text = value == null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export async function buildScheduledReportCsv(report, period, reportProvider = erpService) {
  const rows = [['report_type', 'period_from', 'period_to', 'summary_json', 'data_json']];
  for (const reportType of report.reportTypes) {
    const result = await loadReportData(reportType, period, reportProvider, report.branchId);
    const { data = [], ...summary } = result;
    if (!Array.isArray(data) || data.length === 0) {
      rows.push([reportType, period.from, period.to, JSON.stringify(summary), '']);
      continue;
    }
    for (const item of data) {
      rows.push([reportType, period.from, period.to, JSON.stringify(summary), JSON.stringify(item)]);
    }
  }
  return rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
}

export function createScheduledCustomReportCron({
  mailer,
  reportModel = ScheduledCustomReportCronDataRepository.models.ScheduledCustomReport,
  db,
  reportProvider = erpService,
  clock = () => new Date(),
  log = logger,
  sender = config.SMTP_FROM
}) {
  async function claim(reportId, periodKey) {
    return new TransactionManager(db).run(async (transaction) => {
      const report = await dataRepository.claimScheduledCustomReportFindByPk(reportModel, reportId, transaction);
      if (!report?.active || report.lastRunPeriod === periodKey) return false;
      await records.update(report, { lastRunPeriod: periodKey }, { transaction });
      return true;
    });
  }

  async function runReport(report) {
    const now = clock();
    if (!isDue(report, now)) return { sent: false, skipped: true };
    const localDate = localParts(now, report.timezone).date;
    const period = getScheduledReportPeriod(report.frequency, localDate);
    if (!await claim(report.id, period.key)) return { sent: false, skipped: true };
    try {
      const content = await buildScheduledReportCsv(report, period, reportProvider);
      await mailer.sendMail({
        from: sender,
        to: report.recipientEmail,
        subject: `${report.name} · ${period.from} — ${period.to}`,
        text: `Laporan ${report.name} untuk periode ${period.from} hingga ${period.to}.`,
        attachments: [{
          filename: `${report.name.replace(/[^a-z0-9_-]+/gi, '-')}-${period.from}-${period.to}.csv`,
          content,
          contentType: 'text/csv; charset=utf-8'
        }]
      });
      await dataRepository.runReportScheduledCustomReportUpdate(reportModel, now, report, period);
      return { sent: true, period: period.key };
    } catch (error) {
      await dataRepository.runReportScheduledCustomReportUpdate2(reportModel, report, period);
      log.error({ errorCode: error.code ?? 'SCHEDULED_REPORT_FAILED', reportId: report.id }, 'scheduled custom report failed');
      void operationsMonitoringService.reportJobFailure(error, `scheduled-custom-report-${report.id}`);
      return { sent: false, error };
    }
  }

  async function runDue() {
    const reports = await dataRepository.runDueScheduledCustomReportFindAll(reportModel);
    const results = [];
    for (const report of reports) results.push(await runReport(report));
    return results;
  }

  return {
    runDue,
    async runReport(report) {
      return runReport(report);
    },
    start() {
      return schedule('* * * * *', () => {
        void runDue().catch((error) => {
          log.error({ errorCode: error.code ?? 'SCHEDULED_REPORT_SCAN_FAILED' }, 'scheduled custom report scan failed');
          void operationsMonitoringService.reportJobFailure(error, 'scheduled-custom-report-scan');
        });
      }, { timezone: 'UTC', noOverlap: true });
    }
  };
}

export function createConfiguredScheduledCustomReportCron() {
  if (!config.smtp) return null;
  const mailer = createTransport({
    ...config.smtp,
    connectionTimeout: 10000,
    socketTimeout: 30000
  });
  const job = createScheduledCustomReportCron({ mailer });
  const task = job.start();
  return {
    stop() {
      task.stop();
      mailer.close();
    }
  };
}
