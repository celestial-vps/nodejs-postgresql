import { sequelize } from '../config/database.js';
import { customerCreateMapper, customerUpdateMapper } from '../mappers/customer-mapper.js';
import { CustomerRepository } from '../repositories/customer-repository.js';
import { AppError } from '../utils/errors.js';
import { createEntityImageService } from './entity-image-service.js';

const repository = new CustomerRepository();
const imageService = createEntityImageService({ customerRepository: repository });

export function createCustomerService({
  customerRepository = repository,
  database = sequelize
} = {}) {
  return {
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
