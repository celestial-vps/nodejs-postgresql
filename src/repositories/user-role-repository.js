import { UserRole } from '../config/models.js';

export class UserRoleRepository {
  findById(id) {
    return UserRole.findByPk(id);
  }

  findActiveByCode(code) {
    return UserRole.findOne({ where: { code, active: true } });
  }

  findAll() {
    return UserRole.findAll({ order: [['code', 'ASC']] });
  }

  async create(values) {
    return UserRole.create(values);
  }

  async update(id, values) {
    const role = await UserRole.findByPk(id);
    if (!role) return null;
    return role.update(values);
  }
}
