import { createTransport } from 'nodemailer';
import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { DailyReportRunRepository } from '../repositories/daily-report-run-repository.js';
import { getReport } from './report-service.js';
import { getDateInTimeZone } from '../utils/time-zone.js';
import { operationsMonitoringService } from './operations-monitoring-service.js';
import { sequelize } from '../config/database.js';
import { QueryTypes } from 'sequelize';

const runs = new DailyReportRunRepository();

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

export function dailyReportEmailContent(report) {
  const products = report.topProducts.map((product) => (
    `<tr><td>${escapeHtml(product.productName)}</td><td>${escapeHtml(product.sku)}</td>` +
    `<td>${escapeHtml(product.quantity)}</td><td>${escapeHtml(product.revenue)}</td></tr>`
  )).join('');
  const productLines = report.topProducts.map((product) => (
    `${product.productName} (${product.sku}): ${product.quantity} unit, Rp${product.revenue}`
  )).join('\n') || 'Tidak ada transaksi berhasil.';
  return {
    subject: `Ringkasan POS ${report.date}`,
    text: [
      `Ringkasan transaksi ${report.date} (${report.timeZone})`,
      `Omzet berhasil: Rp${report.revenue}`,
      `Jumlah transaksi berhasil: ${report.transactionCount}`,
      'Produk terlaris:',
      productLines
    ].join('\n'),
    html: `<h1>Ringkasan POS ${escapeHtml(report.date)}</h1>` +
      `<p>Zona waktu: ${escapeHtml(report.timeZone)}</p>` +
      `<p>Omzet berhasil: Rp${escapeHtml(report.revenue)}</p>` +
      `<p>Jumlah transaksi berhasil: ${escapeHtml(report.transactionCount)}</p>` +
      '<h2>Produk terlaris</h2>' +
      `<table><thead><tr><th>Produk</th><th>SKU</th><th>Qty</th><th>Omzet</th></tr></thead>` +
      `<tbody>${products || '<tr><td colspan="4">Tidak ada transaksi berhasil.</td></tr>'}</tbody></table>`
  };
}

export function branchDailyCloseEmailSection(closures = []) {
  if (!closures.length) {
    return {
      text: 'Tidak ada penutupan cabang tercatat untuk tanggal ini.',
      html: '<p>Tidak ada penutupan cabang tercatat untuk tanggal ini.</p>'
    };
  }
  const lines = closures.map((closure) => {
    const summary = closure.summary ?? {};
    const note = closure.closingNote ? `; catatan: ${closure.closingNote}` : '';
    return `${closure.branchName} (${closure.branchCode}): ${summary.completedTransactions ?? 0} transaksi, ` +
      `omzet Rp${summary.salesTotal ?? '0.00'}, selisih kas Rp${summary.cashDifference ?? '0.00'}${note}`;
  });
  const rows = closures.map((closure) => {
    const summary = closure.summary ?? {};
    return `<tr><td>${escapeHtml(closure.branchCode)} · ${escapeHtml(closure.branchName)}</td>` +
      `<td>${escapeHtml(summary.completedTransactions ?? 0)}</td>` +
      `<td>Rp${escapeHtml(summary.salesTotal ?? '0.00')}</td>` +
      `<td>Rp${escapeHtml(summary.cashDifference ?? '0.00')}</td>` +
      `<td>${escapeHtml(closure.closingNote || '—')}</td></tr>`;
  }).join('');
  return {
    text: ['Laporan penutupan cabang:', ...lines].join('\n'),
    html: '<h2>Laporan penutupan cabang</h2><table><thead><tr><th>Cabang</th><th>Transaksi selesai</th>' +
      '<th>Omzet</th><th>Selisih kas</th><th>Catatan penutupan</th></tr></thead>' + `<tbody>${rows}</tbody></table>`
  };
}

async function listBranchClosures(reportDate) {
  return sequelize.query(
    `SELECT b.code AS "branchCode", b.name AS "branchName", c.summary,
            c.closing_note AS "closingNote"
     FROM branch_daily_closures c JOIN store_branches b ON b.id = c.branch_id
     WHERE c.business_date = CAST(:reportDate AS date)
     ORDER BY b.name`,
    { replacements: { reportDate }, type: QueryTypes.SELECT }
  );
}

export function createDailyReportJob({
  mailer,
  recipient,
  timezone = config.DAILY_REPORT_TIMEZONE,
  reportService = getReport,
  runRepository = runs,
  branchCloseProvider = async () => [],
  clock = () => new Date(),
  log = logger,
  sender = config.SMTP_FROM
}) {
  async function runForDate(date = getDateInTimeZone(clock(), timezone)) {
    const claimed = await runRepository.claim(date);
    if (!claimed) return { sent: false, skipped: true, date };

    try {
      const report = await reportService({ period: 'daily', date, timeZone: timezone });
      const closures = await branchCloseProvider(date);
      const closeSection = branchDailyCloseEmailSection(closures);
      const content = dailyReportEmailContent({ ...report, date, timeZone: timezone });
      const messageContent = closures.length ? {
        ...content,
        text: `${content.text}\n\n${closeSection.text}`,
        html: `${content.html}${closeSection.html}`
      } : content;
      await mailer.sendMail({
        from: sender,
        to: recipient,
        ...messageContent
      });
      await runRepository.markSent(date);
      return { sent: true, date };
    } catch (error) {
      const errorCode = error.code ?? 'DAILY_REPORT_FAILED';
      await runRepository.release(date, errorCode);
      throw error;
    }
  }

  return {
    runForDate,
    start(cronExpression = config.dailyReport?.cron ?? config.DAILY_REPORT_CRON) {
      return schedule(cronExpression, () => {
        void runForDate().catch((error) => {
          log.error({ errorCode: error.code ?? 'DAILY_REPORT_FAILED' }, 'daily sales report failed');
          void operationsMonitoringService.reportJobFailure(error, 'daily-sales-report');
        });
      }, {
        timezone,
        noOverlap: true
      });
    }
  };
}

export function createConfiguredDailyReportCron() {
  if (!config.dailyReport || !config.smtp) return null;
  const mailer = createTransport({
    ...config.smtp,
    connectionTimeout: 10000,
    socketTimeout: 30000
  });
  const job = createDailyReportJob({
    mailer,
    recipient: config.dailyReport.recipient,
    timezone: config.dailyReport.timezone,
    branchCloseProvider: listBranchClosures
  });
  const task = job.start(config.dailyReport.cron);
  return {
    stop() {
      task.stop();
      mailer.close();
    }
  };
}
