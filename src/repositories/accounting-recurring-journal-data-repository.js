import { AccountingRecurringJournal, AccountingRecurringJournalRun, AccountingJournal } from '../config/models.js';
/**
 * Sequelize model code of accounting-recurring-journal-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class AccountingRecurringJournalDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { AccountingRecurringJournal, AccountingRecurringJournalRun, AccountingJournal };
  createAccountingRecurringJournalCreate(templateModel, idGenerator, input, createdBy) {
    return templateModel.create({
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
  }
  listAccountingRecurringJournalFindAll(templateModel) {
    return templateModel.findAll({
        order: [['active', 'DESC'], ['name', 'ASC']]
      });
  }
  listAccountingRecurringJournalRunFindAll(runModel, template) {
    return runModel.findAll({
          where: { templateId: template.id },
          order: [['periodDate', 'DESC']],
          limit: 6
        });
  }
  setActiveAccountingRecurringJournalFindByPk(templateModel, id) {
    return templateModel.findByPk(id);
  }
  processDueAccountingRecurringJournalFindAll(templateModel) {
    return templateModel.findAll({
        where: { active: true },
        order: [['startDate', 'ASC'], ['id', 'ASC']]
      });
  }
  processDueAccountingRecurringJournalRunFindOrCreate(runModel, template, periodDate, idGenerator) {
    return runModel.findOrCreate({
            where: { templateId: template.id, periodDate },
            defaults: {
              id: idGenerator(),
              templateId: template.id,
              periodDate,
              status: 'pending'
            }
          });
  }
  processDueAccountingJournalFindOne(journalModel, run) {
    return journalModel.findOne({
            where: { sourceType: 'recurring_journal', sourceId: run.id },
            attributes: ['id']
          });
  }
  processDueAccountingJournalFindOne2(journalModel, run) {
    return journalModel.findOne({
              where: { sourceType: 'recurring_journal', sourceId: run.id },
              attributes: ['id']
            });
  }
}
