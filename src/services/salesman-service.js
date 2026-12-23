import { salesmanUpdateMapper } from '../mappers/salesman-mapper.js';
import {
  createSalesman,
  deactivateSalesman,
  updateSalesman
} from './user-service.js';
import { salesmanCreateMapper } from '../mappers/salesman-mapper.js';
import { SalesmanRepository } from '../repositories/salesman-repository.js';
import { AppError } from '../utils/errors.js';
import { createEntityImageService } from './entity-image-service.js';

const repository = new SalesmanRepository();
const imageService = createEntityImageService({ salesmanRepository: repository });

export function createSalesmanService({
  salesmanRepository = repository,
  createSalesmanUser = createSalesman,
  updateSalesmanUser = updateSalesman,
  deactivateSalesmanUser = deactivateSalesman
} = {}) {
  return {
    list(query) {
      return salesmanRepository.findPage(query);
    },

    create(input, actor = null) {
      return createSalesmanUser(salesmanCreateMapper(input), actor);
    },

    async update(id, input, actor = null) {
      if (!(await salesmanRepository.findById(id))) {
        throw new AppError(404, 'SALESMAN_NOT_FOUND', 'Salesman not found');
      }
      return updateSalesmanUser(id, { ...salesmanUpdateMapper(input), changeReason: input.changeReason }, actor);
    },

    async deactivate(id, actor = null) {
      if (!(await salesmanRepository.findById(id))) {
        throw new AppError(404, 'SALESMAN_NOT_FOUND', 'Salesman not found');
      }
      return deactivateSalesmanUser(id, actor);
    },

    replaceImage(id, file) {
      return imageService.replaceSalesmanImage(id, file);
    },

    removeImage(id) {
      return imageService.removeSalesmanImage(id);
    }
  };
}

export const salesmanService = createSalesmanService();
