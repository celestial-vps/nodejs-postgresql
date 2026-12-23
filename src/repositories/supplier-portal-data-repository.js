import { PurchaseOrderLine, Product, RawMaterial, Vendor, User, PurchaseOrder, SupplierPortalResponse } from '../config/models.js';
import { Op, UniqueConstraintError } from 'sequelize';
/**
 * Sequelize model code of supplier-portal-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SupplierPortalDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { Vendor, User, PurchaseOrder, PurchaseOrderLine, SupplierPortalResponse };
  getSupplierVendorFindOne(vendorModel, userId, transaction, lock) {
    return vendorModel.findOne({
      where: { portalUserId: userId, active: true },
      transaction,
      ...(lock ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  createSupplierPortalServiceCondition(responseModel) {
    return [{
    model: PurchaseOrderLine,
    as: 'items',
    include: [
      { model: Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
    ]
  }, { model: responseModel, as: 'supplierResponse', required: false }];
  }
  linkAccountVendorFindByPk(vendorModel, vendorId, transaction) {
    return vendorModel.findByPk(vendorId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  linkAccountUserFindByPk(userModel, userId, transaction) {
    return userModel.findByPk(userId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  linkAccountVendorFindOne(vendorModel, userId, vendorId, transaction) {
    return vendorModel.findOne({
            where: { portalUserId: userId, id: { [Op.ne]: vendorId } },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  listPurchaseOrdersPurchaseOrderFindAndCountAll(purchaseOrderModel, vendor, orderIncludes, limit, page) {
    return purchaseOrderModel.findAndCountAll({
        where: {
          vendorId: vendor.id,
          status: { [Op.in]: ['ordered', 'partially_received', 'received'] }
        },
        include: orderIncludes,
        order: [['orderDate', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  respondSupplierPortalResponseFindOne2(responseModel, idempotencyKey, transaction) {
    return responseModel.findOne({
            where: { idempotencyKey },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  respondPurchaseOrderFindByPk(purchaseOrderModel, purchaseOrderId, purchaseOrderLineModel, transaction) {
    return purchaseOrderModel.findByPk(purchaseOrderId, {
            include: [{ model: purchaseOrderLineModel, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: purchaseOrderModel }
          });
  }
  respondSupplierPortalResponseFindOne3(responseModel, purchaseOrderId, transaction) {
    return responseModel.findOne({ where: { purchaseOrderId }, transaction });
  }
  respondSupplierPortalResponseCreate(responseModel, idGenerator, purchaseOrderId, vendor, userId, input, lines, idempotencyKey, requestHash, clock, transaction) {
    return responseModel.create({
            id: idGenerator(),
            purchaseOrderId,
            vendorId: vendor.id,
            supplierUserId: userId,
            status: input.status,
            expectedArrivalDate: input.status === 'accepted' ? input.expectedArrivalDate ?? null : null,
            asnNumber: input.status === 'accepted' ? input.asnNumber ?? null : null,
            asnItems: input.status === 'accepted' ? lines : [],
            note: input.note ?? null,
            idempotencyKey,
            requestHash,
            respondedAt: clock()
          }, { transaction });
  }
  respondCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  respondSupplierPortalResponseFindOne(responseModel, idempotencyKey) {
    return responseModel.findOne({ where: { idempotencyKey } });
  }
}
