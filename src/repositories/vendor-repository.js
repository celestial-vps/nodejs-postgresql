import { pageOptions } from './resource-list-query.js';
import { Vendor } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';
import { Op } from 'sequelize';
import { blindIndex, encryptTaxIdentity } from '../utils/field-crypto.js';

export class VendorRepository {
  findPage(query) {
    const where = searchWhere(query.search, ['name', 'phone', 'email', 'address']);
    // NPWP is encrypted: a full 15/16-digit number is matched exactly through its blind index.
    const digits = String(query.search ?? '').replace(/\D/g, '');
    if (/^\d{15,16}$/.test(digits) && String(query.search).trim().replace(/[.\-\s]/g, '') === digits) {
      const byNpwp = { npwpHash: blindIndex(digits) };
      if (where[Op.or]) where[Op.or] = [...where[Op.or], byNpwp];
      else Object.assign(where, byNpwp);
    }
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
    return Vendor.create(encryptTaxIdentity(values));
  }

  async update(id, values) {
    const [count] = await Vendor.update(encryptTaxIdentity(values), { where: { id } });
    return count ? this.findById(id) : null;
  }

  async deactivate(id) {
    return this.update(id, { active: false });
  }
}
