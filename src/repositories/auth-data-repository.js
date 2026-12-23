import { UserRole, UserBranchPermission, InventoryApproval, InventoryWarehouse, Sale } from '../config/models.js';
/** Lookups used by the authorization middleware (role permissions and the branch of the record being acted on). */
export class AuthDataRepository {
  findActiveRolePermissions(roleCode) {
    return UserRole.findOne({ where: { code: roleCode, active: true }, attributes: ['permissions'] });
  }
  listBranchPermissions(userId, branchIds) {
    return UserBranchPermission.findAll({ where: { userId, branchId: branchIds }, attributes: ['branchId', 'actions'] });
  }
  findInventoryApprovalBranch(id) {
    return InventoryApproval.findByPk(id, { attributes: ['id', 'branchId'] });
  }
  findWarehouseBranch(id) {
    return InventoryWarehouse.findByPk(id, { attributes: ['id', 'branchId'] });
  }
  findSaleWarehouse(id) {
    return Sale.findByPk(id, { attributes: ['id', 'warehouseId'] });
  }
}
