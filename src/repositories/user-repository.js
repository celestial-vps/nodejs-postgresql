import { literal } from 'sequelize';
import { User } from '../config/models.js';
import { pageOptions, pagedResult, searchWhere } from '../utils/resource-list-query.js';

export class UserRepository {
  findByEmail(email) {
    return User.findOne({ where: { email } });
  }

  findById(id, options = {}) {
    return User.findByPk(id, options);
  }

  create(values) {
    return User.create(values);
  }

  list(filters = {}) {
    return User.findAll({
      where: filters,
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
      order: [[sortBy, query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then((result) => pagedResult(result, query));
  }

  async update(id, values) {
    const [count] = await User.update(values, { where: { id } });
    return count ? this.findById(id) : null;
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
