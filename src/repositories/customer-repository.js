import { pageOptions } from './resource-list-query.js';
import { Customer, User, UserRole } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';
import { encryptTaxIdentity } from '../utils/field-crypto.js';

export class CustomerRepository {
  findActiveSalesman(id, transaction) {
    return User.findOne({
      where: { id, role: 'salesman', active: true },
      include: [{
        model: UserRole,
        as: 'roleRecord',
        where: { code: 'salesman', active: true },
        required: true,
        attributes: []
      }],
      transaction
    });
  }

  async findPage(query, requester) {
    const sortOrder = (query.sortOrder || 'asc').toUpperCase();
    const search = query.search
      ? searchWhere(query.search, ['name', 'phone', 'email', 'customerCode', 'companyName', '$salesman.name$'])
      : {};
    const result = await Customer.findAndCountAll({
      where: {
        ...(requester.role === 'salesman' ? { salesmanId: requester.id } : {}),
        ...search
      },
      include: [{ model: User, as: 'salesman', attributes: ['name'] }],
      distinct: true,
      order: query.sortBy === 'salesmanName'
        ? [[{ model: User, as: 'salesman' }, 'name', sortOrder], ['name', 'ASC']]
        : [[['name', 'phone', 'companyName', 'customerCode'].includes(query.sortBy) ? query.sortBy : 'name', sortOrder]],
      ...pageOptions(query)
    });
    const page = pagedResult(result, query);
    return {
      ...page,
      data: page.data.map((customer) => ({
        ...customer.get({ plain: true }),
        salesmanName: customer.salesman?.name ?? null
      }))
    };
  }

  findById(id, transaction) {
    return Customer.findByPk(id, {
      include: [{ model: User, as: 'salesman', attributes: ['name'] }],
      transaction
    });
  }

  findByAccountId(userId) {
    return Customer.findOne({ where: { userId, active: true } });
  }

  create(values, transaction) {
    return Customer.create(encryptTaxIdentity(values), { transaction });
  }

  async update(id, values, transaction) {
    const [count] = await Customer.update(encryptTaxIdentity(values), { where: { id }, transaction });
    return count ? this.findById(id, transaction) : null;
  }

  async deactivate(id) {
    return this.update(id, { active: false });
  }
}
