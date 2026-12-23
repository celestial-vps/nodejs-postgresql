import { pageOptions } from './resource-list-query.js';
import { StoreBranch, User } from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';

export class SalesmanRepository {
  findPage(query) {
    const search = query.search
      ? searchWhere(query.search, ['name', 'email', 'phone', 'employeeCode', 'territory'])
      : {};
    return User.findAndCountAll({
      where: { role: 'salesman', ...search },
      include: [{ model: StoreBranch, as: 'branches', attributes: ['id'] }],
      distinct: true,
      order: [[query.sortBy === 'email' ? 'email' : 'name', query.sortOrder.toUpperCase()]],
      ...pageOptions(query)
    }).then(({ rows, count }) => pagedResult({
      rows: rows.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        employeeCode: user.employeeCode,
        territory: user.territory,
        commissionRate: user.commissionRate,
        imageUrl: user.imageUrl,
        active: user.active,
        branches: user.branches
      })),
      count
    }, query));
  }

  findById(id) {
    return User.findOne({
      where: { id, role: 'salesman' },
      include: [{ model: StoreBranch, as: 'branches', attributes: ['id'] }]
    });
  }

  async update(id, values) {
    const [count] = await User.update(values, { where: { id, role: 'salesman' } });
    return count ? this.findById(id) : null;
  }
}
