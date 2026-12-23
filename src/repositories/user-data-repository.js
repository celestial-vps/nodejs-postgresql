import { UserBranchAccessHistory, Customer } from '../config/models.js';
/**
 * Sequelize model code of user-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class UserDataRepository {
  createUserUserBranchAccessHistoryCreate(user, actor, branches, input, transaction) {
    return UserBranchAccessHistory.create({
      targetUserId: user.id,
      actorUserId: actor?.id ?? null,
      action: 'assigned',
      previousBranchIds: [],
      newBranchIds: branches.map((branch) => branch.id).sort(),
      changeReason: input.changeReason?.trim() || 'Penugasan cabang awal saat pembuatan akun'
    }, { transaction });
  }
  registerCustomerCustomerCreate(user, input, transaction) {
    return Customer.create({
      userId: user.id,
      name: input.name,
      email: input.email,
      phone: input.phone ?? null,
      address: input.address ?? null,
      salesmanId: null,
      active: true
    }, { transaction });
  }
  updateUserUserBranchAccessHistoryCreate2(current, actor, previousIds, nextIds, changeReason, transaction) {
    return UserBranchAccessHistory.create({
          targetUserId: current.id,
          actorUserId: actor?.id ?? null,
          action: 'updated',
          previousBranchIds: previousIds,
          newBranchIds: nextIds,
          changeReason: changeReason.trim()
        }, { transaction });
  }
  listBranchAccessHistoryUserBranchAccessHistoryFindAll(userId) {
    return UserBranchAccessHistory.findAll({
    where: { targetUserId: userId },
    order: [['createdAt', 'DESC']],
    limit: 200
  });
  }
}
