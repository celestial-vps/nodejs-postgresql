import { pageOptions, searchWhere } from './resource-list-query.js';
import { Op } from 'sequelize';
import { Equipment } from '../config/models.js';
import { pagedResult } from './resource-list-query.js';

export class EquipmentRepository {
  findPage(query, branchIds = null) {
    return Equipment.findAndCountAll({
      where: {
        ...searchWhere(query.search, ['name', 'category', 'serialNumber', 'assetTag', 'manufacturer', 'model', 'location', 'status']),
        ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
      },
      order: [[query.sortBy === 'purchaseCost' ? 'purchaseCost' : 'name', query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  findById(id) {
    return Equipment.findByPk(id);
  }

  create(values) {
    return Equipment.create(values);
  }

  async update(id, values) {
    const [count] = await Equipment.update(values, { where: { id } });
    return count ? this.findById(id) : null;
  }

  async deactivate(id) {
    return this.update(id, { active: false });
  }
}
