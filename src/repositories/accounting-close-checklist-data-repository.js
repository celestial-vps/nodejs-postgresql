import { User, AccountingCloseChecklist, AccountingCloseChecklistTask } from '../config/models.js';
import { randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
/**
 * Sequelize model code of accounting-close-checklist-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class AccountingCloseChecklistDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { AccountingCloseChecklist, AccountingCloseChecklistTask };
  moduleCondition() {
    return [
  { model: User, as: 'owner', attributes: ['id', 'name'] },
  { model: User, as: 'completedByUser', attributes: ['id', 'name'] },
  { model: User, as: 'reviewedByUser', attributes: ['id', 'name'] }
];
  }
  getChecklistAccountingCloseChecklistFindByPk(checklistModel, checklistId, transaction) {
    return checklistModel.findByPk(checklistId, { transaction });
  }
  getChecklistAccountingCloseChecklistTaskFindAll(taskModel, checklistId, taskIncludes, transaction) {
    return taskModel.findAll({
      where: { checklistId },
      include: taskIncludes,
      order: [['position', 'ASC']],
      transaction
    });
  }
  refreshChecklistStatusAccountingCloseChecklistFindByPk(checklistModel, checklistId, transaction) {
    return checklistModel.findByPk(checklistId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }
  refreshChecklistStatusAccountingCloseChecklistTaskFindAll(taskModel, checklistId, transaction) {
    return taskModel.findAll({
      where: { checklistId },
      attributes: ['status'],
      raw: true,
      transaction
    });
  }
  getByRangeAccountingCloseChecklistFindOne(checklistModel, startDate, endDate) {
    return checklistModel.findOne({ where: { startDate, endDate } });
  }
  createAccountingCloseChecklistFindOne2(checklistModel, startDate, endDate, transaction) {
    return checklistModel.findOne({
            where: { startDate, endDate },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createAccountingCloseChecklistCreate(checklistModel, startDate, endDate, userId, transaction) {
    return checklistModel.create({
            id: randomUUID(),
            startDate,
            endDate,
            createdBy: userId
          }, { transaction });
  }
  createAccountingCloseChecklistTaskBulkCreate(taskModel, DEFAULT_TASKS, checklist, transaction) {
    return taskModel.bulkCreate(DEFAULT_TASKS.map(([taskCode, title], index) => ({
            id: randomUUID(),
            checklistId: checklist.id,
            taskCode,
            title,
            position: index + 1,
            status: 'pending'
          })), { transaction });
  }
  createCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  createAccountingCloseChecklistFindOne(checklistModel, startDate, endDate) {
    return checklistModel.findOne({ where: { startDate, endDate } });
  }
  completeTaskAccountingCloseChecklistTaskFindOne(taskModel, taskId, checklistId, transaction) {
    return taskModel.findOne({
          where: { id: taskId, checklistId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reviewTaskAccountingCloseChecklistTaskFindOne2(taskModel, taskId, checklistId, transaction) {
    return taskModel.findOne({
          where: { id: taskId, checklistId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
}
