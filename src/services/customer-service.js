import { sequelize } from '../config/database.js';
import { customerCreateMapper, customerUpdateMapper } from '../mappers/customer-mapper.js';
import { CustomerRepository } from '../repositories/customer-repository.js';
import { CustomerStoreCreditTransaction, LoyaltyTransaction } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { createEntityImageService } from './entity-image-service.js';

const repository = new CustomerRepository();
const imageService = createEntityImageService({ customerRepository: repository });

export function createCustomerService({
  customerRepository = repository,
  database = sequelize,
  storeCreditTransactionModel = CustomerStoreCreditTransaction,
  loyaltyTransactionModel = LoyaltyTransaction
} = {}) {
  return {
    async getMyProfile(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return customer;
    },

    async getMyStoreCreditHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await storeCreditTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'amount', 'balanceAfter', 'saleId', 'saleReturnId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
      return {
        balance: customer.storeCreditBalance ?? '0.00',
        transactions
      };
    },

    async getMyLoyaltyHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await loyaltyTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'points', 'description', 'saleId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
      return {
        balance: customer.loyaltyPoints ?? 0,
        membershipTier: customer.membershipTier ?? 'standard',
        transactions
      };
    },

    list(query, requester) {
      return customerRepository.findPage(query, requester);
    },

    async create(input) {
      const values = customerCreateMapper(input);
      const customer = await database.transaction(async (transaction) => {
        if (!(await customerRepository.findActiveSalesman(values.salesmanId, transaction))) {
          throw new AppError(400, 'INVALID_SALESMAN', 'Assigned user must be an active salesman');
        }
        return customerRepository.create(values, transaction);
      });
      return customerRepository.findById(customer.id);
    },

    async update(id, input) {
      const values = customerUpdateMapper(input);
      if (Object.hasOwn(values, 'salesmanId')) {
        const salesman = await customerRepository.findActiveSalesman(values.salesmanId);
        if (!salesman) {
          throw new AppError(400, 'INVALID_SALESMAN', 'Assigned user must be an active salesman');
        }
      }
      const customer = await customerRepository.update(id, values);
      if (!customer) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Customer record not found');
      return customer;
    },

    async deactivate(id) {
      const customer = await customerRepository.deactivate(id);
      if (!customer) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Customer record not found');
      return customer;
    },

    replaceImage(id, file) {
      return imageService.replaceCustomerImage(id, file);
    },

    removeImage(id) {
      return imageService.removeCustomerImage(id);
    }
  };
}

export const customerService = createCustomerService();
