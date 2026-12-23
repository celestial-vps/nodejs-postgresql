import { StoreBranch, InventoryWarehouse } from '../config/models.js';
/**
 * Sequelize model code of branch-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class BranchDataRepository {
  getBranchDashboardStoreBranchFindAll(branchWhere) {
    return StoreBranch.findAll({
    where: branchWhere,
    attributes: ['id', 'code', 'name'],
    order: [['name', 'ASC']]
  });
  }
  updateBranchInventoryWarehouseCount(id) {
    return InventoryWarehouse.count({
    where: { branchId: id, isPosDefault: true }
  });
  }
  defaultBranchAssignmentStoreBranchFindOne(transaction) {
    return StoreBranch.findOne({
    where: { code: 'MAIN', active: true },
    attributes: ['id'],
    transaction
  });
  }
}
