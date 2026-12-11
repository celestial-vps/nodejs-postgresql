import { ProductCategoryRepository } from '../repositories/product-category-repository.js';
import { AppError } from '../utils/errors.js';
import { invalidatePublicProductListCache } from './product-list-cache.js';

const repository = new ProductCategoryRepository();

export function createProductCategoryService({ productCategoryRepository = repository } = {}) {
  return {
    list(query) {
      return productCategoryRepository.findPage(query);
    },

    create(input) {
      return productCategoryRepository.create(input);
    },

    async update(id, input) {
      const category = await productCategoryRepository.update(id, input);
      if (!category) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Product category not found');
      await invalidatePublicProductListCache();
      return category;
    },

    async deactivate(id) {
      const category = await productCategoryRepository.deactivate(id);
      if (!category) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Product category not found');
      return category;
    }
  };
}

export const productCategoryService = createProductCategoryService();
