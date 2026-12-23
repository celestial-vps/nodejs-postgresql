import { randomUUID } from 'node:crypto';
import { RawMaterial, SupplierCostChangeRequest, Vendor } from '../config/models.js';
/**
 * Sequelize model code of supplier-cost-approval-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SupplierCostApprovalDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { RawMaterial, SupplierCostChangeRequest, Vendor };
  listSupplierCostChangeRequestFindAll(requestModel, status, rawMaterialModel, vendorModel) {
    return requestModel.findAll({
        where: status ? { status } : undefined,
        include: [
          { model: rawMaterialModel, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unitCost'] },
          { model: vendorModel, as: 'vendor', attributes: ['id', 'name'] }
        ],
        order: [['createdAt', 'DESC']]
      });
  }
  requestRawMaterialFindByPk(rawMaterialModel, rawMaterialId, transaction) {
    return rawMaterialModel.findByPk(rawMaterialId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  requestSupplierCostChangeRequestFindOne(requestModel, rawMaterialId, transaction) {
    return requestModel.findOne({
          where: { rawMaterialId, status: 'pending' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  requestSupplierCostChangeRequestCreate(requestModel, rawMaterialId, material, currentUnitCost, proposedUnitCost, changePercent, input, actorId, transaction) {
    return requestModel.create({
          id: randomUUID(),
          rawMaterialId,
          vendorId: material.preferredVendorId,
          currentUnitCost,
          proposedUnitCost,
          changePercent: Number.isFinite(changePercent) ? changePercent : 99999.9999,
          reason: input.reason.trim(),
          requestedBy: actorId,
          status: 'pending'
        }, { transaction });
  }
  reviewSupplierCostChangeRequestFindByPk(requestModel, id, transaction) {
    return requestModel.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reviewRawMaterialFindByPk2(rawMaterialModel, request, transaction) {
    return rawMaterialModel.findByPk(request.rawMaterialId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
}
