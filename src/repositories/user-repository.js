import { pageOptions } from './resource-list-query.js';
import { literal } from 'sequelize';
import { StoreBranch, User } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';

export class UserRepository {
  findByEmail(email) {
    return User.findOne({ where: { email } });
  }

  findById(id, options = {}) {
    return User.findByPk(id, {
      include: [{ model: StoreBranch, as: 'branches', attributes: ['id', 'code', 'name'] }],
      ...options
    });
  }

  create(values, options = {}) {
    return User.create(values, options);
  }

  list(filters = {}) {
    return User.findAll({
      where: filters,
      include: [{ model: StoreBranch, as: 'branches', attributes: ['id', 'code', 'name'] }],
      order: [['name', 'ASC']]
    });
  }

  findPage(query) {
    const where = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.search ? searchWhere(query.search, ['name', 'email', 'phone', 'employeeCode']) : {})
    };
    const sortBy = ['name', 'email', 'role', 'phone', 'createdAt'].includes(query.sortBy)
      ? query.sortBy
      : 'name';
    return User.findAndCountAll({
      where,
      include: [{ model: StoreBranch, as: 'branches', attributes: ['id', 'code', 'name'] }],
      distinct: true,
      order: [[sortBy, query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  async update(id, values, options = {}) {
    const [count] = await User.update(values, { where: { id }, ...options });
    return count ? this.findById(id, options) : null;
  }

  async consumeMfaCounter(id, expectedCounter, nextCounter, transaction) {
    const [count] = await User.update(
      { mfaLastCounter: nextCounter },
      { where: { id, mfaEnabled: true, mfaLastCounter: expectedCounter }, transaction }
    );
    return count === 1;
  }

  async updateMfaState(id, enabled, values, transaction) {
    const [count] = await User.update({
      ...values,
      authVersion: literal('auth_version + 1')
    }, {
      where: { id, mfaEnabled: !enabled },
      transaction
    });
    return count === 1;
  }
}
