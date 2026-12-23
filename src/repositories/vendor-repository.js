import { pageOptions } from './resource-list-query.js';
import { Vendor } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';

export class VendorRepository {
  findPage(query) {
    const where = searchWhere(query.search, ['name', 'phone', 'email', 'address', 'npwp']);
    if (query.activeOnly) where.active = true;
    return Vendor.findAndCountAll({
      where,
      order: [[query.sortBy === 'email' ? 'email' : 'name', query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  findById(id) {
    return Vendor.findByPk(id);
  }

  create(values) {
    return Vendor.create(values);
  }

  async update(id, values) {
    const [count] = await Vendor.update(values, { where: { id } });
    return count ? this.findById(id) : null;
  }

  async deactivate(id) {
    return this.update(id, { active: false });
  }
}
