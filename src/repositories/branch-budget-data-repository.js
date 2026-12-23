import { Op } from 'sequelize';
import { BranchBudget, BranchOperatingExpense, StoreBranch } from '../config/models.js';
/**
 * Sequelize model code of branch-budget-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchBudgetDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { BranchBudget, BranchOperatingExpense, StoreBranch };
  saveStoreBranchFindByPk(branchModel, input, transaction) {
    return branchModel.findByPk(input.branchId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  saveBranchBudgetFindOrCreate(budgetModel, branch, budgetMonth, input, idGenerator, amount, actorId, transaction) {
    return budgetModel.findOrCreate({
          where: { branchId: branch.id, budgetMonth, category: input.category },
          defaults: {
            id: idGenerator(),
            branchId: branch.id,
            budgetMonth,
            category: input.category,
            budgetAmount: amount.toFixed(2),
            notes: input.notes?.trim() || null,
            createdBy: actorId
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reportCondition(start, branchId, branchIds) {
    return {
        budgetMonth: start,
        ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
      };
  }
  reportCondition2(budgetModel, where, branchModel, sqlRepository, start, endExclusive, branchId, branchIds) {
    return [
        budgetModel.findAll({
          where,
          include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
          order: [['branchId', 'ASC'], ['category', 'ASC']]
        }),
        sqlRepository.report({ start, endExclusive, branchId: branchId ?? null, branchIds: Array.isArray(branchIds) ? branchIds : null })
      ];
  }
  listBranchBudgetFindAll(budgetModel, monthDate, month, branchId, branchIds, branchModel) {
    return budgetModel.findAll({
        where: {
          budgetMonth: monthDate(month),
          ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
        },
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
        order: [['branchId', 'ASC'], ['category', 'ASC']]
      });
  }
}
