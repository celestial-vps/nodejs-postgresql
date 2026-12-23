import { UniqueConstraintError } from 'sequelize';
/**
 * Sequelize model code of customer-privacy-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CustomerPrivacyDataRepository {
  createRequestCondition(error) {
    return error instanceof UniqueConstraintError
          || error?.original?.code === '23505'
          || error?.parent?.code === '23505';
  }
}
