import { randomUUID } from 'node:crypto';
import { AccountingJournal, AccountingRecurringJournal, AccountingRecurringJournalRun } from '../config/models.js';
import { accountingService } from './accounting-service.js';
import { AppError } from '../utils/errors.js';

const isIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const nextMonth = (month) => {
  const [year, value] = month.split('-').map(Number);
  return value === 12
    ? `${year + 1}-01`
    : `${year}-${String(value + 1).padStart(2, '0')}`;
};

export function dueRecurringJournalPeriods(template, asOf) {
  if (!isIsoDate(asOf)) throw new AppError(400, 'INVALID_RUN_DATE', 'Tanggal proses harus berupa tanggal ISO yang valid');
  const periods = [];
  let month = template.startDate.slice(0, 7);
  const lastMonth = asOf.slice(0, 7);
  while (month <= lastMonth) {
    const periodDate = `${month}-${String(template.dayOfMonth).padStart(2, '0')}`;
    if (periodDate >= template.startDate &&
        periodDate <= asOf &&
        (!template.endDate || periodDate <= template.endDate)) {
      periods.push(periodDate);
    }
    month = nextMonth(month);
  }
  return periods;
}

export function createAccountingRecurringJournalService({
  templateModel = AccountingRecurringJournal,
  runModel = AccountingRecurringJournalRun,
  journalModel = AccountingJournal,
  accounting = accountingService,
  idGenerator = randomUUID
} = {}) {
  return {
    async create(input, createdBy) {
      if (!isIsoDate(input.startDate) || (input.endDate && !isIsoDate(input.endDate)) ||
          (input.endDate && input.endDate < input.startDate)) {
        throw new AppError(400, 'INVALID_RECURRING_JOURNAL_DATES', 'Rentang tanggal template jurnal tidak valid');
      }
      const template = await templateModel.create({
        id: idGenerator(),
        name: input.name.trim(),
        description: input.description.trim(),
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        dayOfMonth: input.dayOfMonth,
        lines: input.lines,
        active: true,
        createdBy
      });
      return template.get ? template.get({ plain: true }) : template;
    },

    async list() {
      const templates = await templateModel.findAll({
        order: [['active', 'DESC'], ['name', 'ASC']]
      });
      return Promise.all(templates.map(async (value) => {
        const template = value.get ? value.get({ plain: true }) : value;
        const runs = await runModel.findAll({
          where: { templateId: template.id },
          order: [['periodDate', 'DESC']],
          limit: 6
        });
        return {
          ...template,
          recentRuns: runs.map((run) => run.get ? run.get({ plain: true }) : run)
        };
      }));
    },

    async setActive(id, active) {
      const template = await templateModel.findByPk(id);
      if (!template) throw new AppError(404, 'RECURRING_JOURNAL_NOT_FOUND', 'Template jurnal berulang tidak ditemukan');
      await template.update({ active });
      return template.get ? template.get({ plain: true }) : template;
    },

    async processDue(asOf, actorId = null) {
      if (!isIsoDate(asOf)) throw new AppError(400, 'INVALID_RUN_DATE', 'Tanggal proses harus berupa tanggal ISO yang valid');
      const templates = await templateModel.findAll({
        where: { active: true },
        order: [['startDate', 'ASC'], ['id', 'ASC']]
      });
      const summary = { asOf, posted: [], skipped: [], failures: [] };
      for (const value of templates) {
        const template = value.get ? value.get({ plain: true }) : value;
        for (const periodDate of dueRecurringJournalPeriods(template, asOf)) {
          const [run] = await runModel.findOrCreate({
            where: { templateId: template.id, periodDate },
            defaults: {
              id: idGenerator(),
              templateId: template.id,
              periodDate,
              status: 'pending'
            }
          });
          if (run.status === 'succeeded') {
            summary.skipped.push({ templateId: template.id, periodDate, reason: 'already_posted' });
            continue;
          }
          const existingJournal = await journalModel.findOne({
            where: { sourceType: 'recurring_journal', sourceId: run.id },
            attributes: ['id']
          });
          if (existingJournal) {
            await run.update({ status: 'succeeded', journalId: existingJournal.id, errorMessage: null });
            summary.skipped.push({ templateId: template.id, periodDate, reason: 'recovered_existing_journal' });
            continue;
          }
          try {
            const journal = await accounting.createJournal({
              entryDate: periodDate,
              description: `${template.name}: ${template.description}`.slice(0, 500),
              sourceType: 'recurring_journal',
              sourceId: run.id,
              lines: template.lines
            }, actorId ?? template.createdBy);
            await run.update({
              status: 'succeeded',
              journalId: journal.id,
              errorMessage: null
            });
            summary.posted.push({ templateId: template.id, periodDate, journalId: journal.id });
          } catch (error) {
            const recoveredJournal = await journalModel.findOne({
              where: { sourceType: 'recurring_journal', sourceId: run.id },
              attributes: ['id']
            });
            if (recoveredJournal) {
              await run.update({
                status: 'succeeded',
                journalId: recoveredJournal.id,
                errorMessage: null
              });
              summary.skipped.push({ templateId: template.id, periodDate, reason: 'recovered_existing_journal' });
              continue;
            }
            const errorMessage = String(error?.message ?? 'Jurnal berulang gagal diposting').slice(0, 500);
            await run.update({ status: 'failed', errorMessage });
            summary.failures.push({ templateId: template.id, periodDate, error: errorMessage });
          }
        }
      }
      return summary;
    }
  };
}

export const accountingRecurringJournalService = createAccountingRecurringJournalService();
