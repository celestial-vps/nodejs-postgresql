import { pageOptions } from './resource-list-query.js';
import { Op } from 'sequelize';
import { Product, ProductCategory } from '../config/models.js';
import { sequelize } from '../config/database.js';
import { pagedResult } from './resource-list-query.js';

export class ProductCategoryRepository {
  findPage(query) {
    const where = {};
    if (!query.includeInactive) where.active = true;
    if (query.search) {
      const escaped = query.search.replace(/[\\%_]/g, '\\$&');
      where.name = { [Op.iLike]: `%${escaped}%` };
    }
    return ProductCategory.findAndCountAll({
      where,
      order: [[query.sortBy || 'name', (query.sortOrder || 'asc').toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  findById(id, transaction) {
    return ProductCategory.findByPk(id, transaction ? { transaction } : undefined);
  }

  create(values) {
    return ProductCategory.create(values);
  }

  async update(id, values) {
    return sequelize.transaction(async (transaction) => {
      const [count] = await ProductCategory.update(values, { where: { id }, transaction });
      if (!count) return null;
      if (values.name !== undefined) {
        await Product.update({ category: values.name }, { where: { categoryId: id }, transaction });
      }
      return this.findById(id, transaction);
    });
  }

  deactivate(id) {
    return this.update(id, { active: false });
  }
}
