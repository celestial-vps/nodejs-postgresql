import { Op } from 'sequelize';
import { BranchOperatingExpense, StoreBranch } from '../config/models.js';
/**
 * Sequelize model code of branch-operating-cost-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchOperatingCostDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { BranchOperatingExpense, StoreBranch };
  createStoreBranchFindByPk(branchModel, input) {
    return branchModel.findByPk(input.branchId);
  }
  createBranchOperatingExpenseCreate(expenseModel, idGenerator, input, actorId) {
    return expenseModel.create({
        id: idGenerator(),
        branchId: input.branchId,
        category: input.category,
        description: input.description.trim(),
        amount: Number(input.amount).toFixed(2),
        expenseDate: input.expenseDate,
        reference: input.reference?.trim() || null,
        notes: input.notes?.trim() || null,
        createdBy: actorId
      });
  }
  listCondition(branchId, branchIds, category, from, to) {
    return {
        ...(branchId ? { branchId } : Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {}),
        ...(category && category !== 'all' ? { category } : {}),
        ...(from || to ? {
          expenseDate: {
            ...(from ? { [Op.gte]: from } : {}),
            ...(to ? { [Op.lte]: to } : {})
          }
        } : {})
      };
  }
  listBranchOperatingExpenseFindAndCountAll(expenseModel, where, branchModel, limit, page) {
    return expenseModel.findAndCountAll({
        where,
        include: [{ model: branchModel, as: 'branch', attributes: ['id', 'code', 'name'] }],
        order: [['expenseDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
  }
}
