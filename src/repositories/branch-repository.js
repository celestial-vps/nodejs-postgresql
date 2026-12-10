import { Op } from 'sequelize';
import { InventoryWarehouse, StoreBranch, UserBranchAccess } from '../config/models.js';

export class BranchRepository {
  findAll(branchIds = null) {
    return StoreBranch.findAll({
      ...(Array.isArray(branchIds) ? { where: { id: { [Op.in]: branchIds } } } : {}),
      include: [{
        model: InventoryWarehouse,
        as: 'warehouses',
        attributes: ['id', 'code', 'name', 'active', 'isPosDefault']
      }],
      order: [['name', 'ASC'], [{ model: InventoryWarehouse, as: 'warehouses' }, 'name', 'ASC']]
    });
  }

  findById(id, options = {}) {
    return StoreBranch.findByPk(id, options);
  }

  findByCode(code) {
    return StoreBranch.findOne({ where: { code } });
  }

  create(values, options = {}) {
    return StoreBranch.create(values, options);
  }

  findActiveByIds(ids, options = {}) {
    return StoreBranch.findAll({
      where: { id: { [Op.in]: ids }, active: true },
      attributes: ['id'],
      ...options
    });
  }

  findUserBranchIds(userId, options = {}) {
    return UserBranchAccess.findAll({
      where: { userId },
      attributes: ['branchId'],
      ...options
    }).then((rows) => rows.map((row) => row.branchId));
  }
}
