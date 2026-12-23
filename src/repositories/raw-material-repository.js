import { pageOptions } from './resource-list-query.js';
import { RawMaterial, Vendor } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';

export class RawMaterialRepository {
  findPage(query) {
    return RawMaterial.findAndCountAll({
      where: searchWhere(query.search, ['name', 'sku', 'barcode', 'category', 'unit', 'storageLocation']),
      include: [{ model: Vendor, as: 'preferredVendor', attributes: ['name'] }],
      order: [[query.sortBy === 'sku' ? 'sku' : 'name', query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  findById(id, transaction) {
    return RawMaterial.findByPk(id, {
      ...(transaction ? { transaction } : {}),
      include: [{ model: Vendor, as: 'preferredVendor', attributes: ['name'] }]
    });
  }

  async create(values, transaction) {
    const material = await RawMaterial.create(values, transaction ? { transaction } : undefined);
    return this.findById(material.id, transaction);
  }

  async update(id, values, transaction) {
    const [count] = await RawMaterial.update(values, { where: { id }, transaction });
    return count ? this.findById(id, transaction) : null;
  }

  async deactivate(id) {
    return this.update(id, { active: false });
  }
}
