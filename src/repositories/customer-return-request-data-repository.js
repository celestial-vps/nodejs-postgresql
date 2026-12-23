import { Op, UniqueConstraintError } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { InventoryWarehouse, CustomerReturnRequest, Customer, Sale, SaleItem, SaleReturnLine, UserNotification } from '../config/models.js';
/**
 * Sequelize model code of customer-return-request-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CustomerReturnRequestDataRepository {
  /** Default models, used by the service when no test double is injected. */
  static models = { CustomerReturnRequest, Customer, Sale, SaleItem, SaleReturnLine, UserNotification };
  createMineCustomerFindOne(customerModel, userId) {
    return customerModel.findOne({ where: { userId, active: true } });
  }
  createMineCustomerReturnRequestFindOne(requestModel, idempotencyKey) {
    return requestModel.findOne({ where: { idempotencyKey } });
  }
  createMineSaleFindByPk(saleModel, saleId, saleItemModel, transaction) {
    return saleModel.findByPk(saleId, {
            include: [{ model: saleItemModel, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
  }
  createMineCustomerReturnRequestFindOne3(requestModel, saleId, transaction) {
    return requestModel.findOne({
            where: { saleId, status: 'pending' },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createMineSaleReturnLineFindAll(returnLineModel, itemIds, transaction) {
    return returnLineModel.findAll({
            where: { saleItemId: { [Op.in]: itemIds } },
            transaction
          });
  }
  createMineCustomerReturnRequestCreate(requestModel, saleId, customer, userId, idempotencyKey, input, transaction) {
    return requestModel.create({
            id: randomUUID(),
            saleId,
            customerId: customer.id,
            requestedBy: userId,
            idempotencyKey,
            requestData: input,
            status: 'pending'
          }, { transaction });
  }
  createMineCondition(error) {
    return error instanceof UniqueConstraintError;
  }
  createMineCustomerReturnRequestFindOne2(requestModel, idempotencyKey) {
    return requestModel.findOne({ where: { idempotencyKey } });
  }
  listMineCustomerFindOne(customerModel, userId) {
    return customerModel.findOne({ where: { userId, active: true } });
  }
  listMineCustomerReturnRequestFindAndCountAll(requestModel, customer, status, limit, page) {
    return requestModel.findAndCountAll({
        where: { customerId: customer.id, ...(status === 'all' ? {} : { status }) },
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  listAllInventoryWarehouseFindAll(branchIds) {
    return InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  listAllSaleFindAll(saleModel, warehouseIds) {
    return saleModel.findAll({
        where: { warehouseId: { [Op.in]: warehouseIds } }, attributes: ['id']
      });
  }
  listAllCustomerReturnRequestFindAndCountAll(requestModel, status, branchIds, saleIds, limit, page) {
    return requestModel.findAndCountAll({
        where: { ...(status === 'all' ? {} : { status }), ...(Array.isArray(branchIds) ? { saleId: { [Op.in]: saleIds } } : {}) },
        order: [['createdAt', 'ASC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit
      });
  }
  reviewCustomerReturnRequestFindByPk(requestModel, requestId, transaction) {
    return requestModel.findByPk(requestId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reviewSaleFindByPk2(saleModel, request, transaction) {
    return saleModel.findByPk(request.saleId, {
            include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: ['id', 'branchId'], required: false }],
            transaction
          });
  }
  reviewUserNotificationCreate(notificationModel, request, status, saleReturn, transaction) {
    return notificationModel.create({
          userId: request.requestedBy,
          category: 'order',
          title: status === 'approved' ? 'Pengajuan retur disetujui' : 'Pengajuan retur ditolak',
          body: status === 'approved'
            ? `Pengajuan retur untuk transaksi ${request.saleId} telah diproses.`
            : `Pengajuan retur untuk transaksi ${request.saleId} ditolak.`,
          data: { returnRequestId: request.id, saleId: request.saleId, status, saleReturnId: saleReturn?.id ?? null }
        }, { transaction });
  }
}
