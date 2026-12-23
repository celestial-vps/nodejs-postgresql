import { PosBusinessPolicy } from '../config/models.js';
/**
 * Sequelize model code of pos-business-policy.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class PosBusinessPolicyDataRepository {
  getPosBusinessPolicyPosBusinessPolicyFindByPk(transaction) {
    return PosBusinessPolicy.findByPk(1, transaction ? { transaction } : undefined);
  }
}
