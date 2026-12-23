import { SaleReturn, Sale, SaleReturnLine, SaleItem, InventorySerial, InventoryEvent, InventoryMovement, Customer, InventoryWarehouse, PosGiftCard, PosGiftCardTransaction, CustomerStoreCreditTransaction } from '../config/models.js';
import { Op, UniqueConstraintError } from 'sequelize';
import { randomUUID } from 'node:crypto';
/**
 * Sequelize model code of sales-return-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SalesReturnDataRepository {
  findReturnSaleReturnFindByPk(id, transaction) {
    return SaleReturn.findByPk(id, {
      include: [
        { model: Sale, as: 'sale', attributes: ['id', 'total', 'paymentMethod', 'giftCardAmount', 'storeCreditAmount', 'customerId'] },
        {
          model: SaleReturnLine,
          as: 'lines',
          include: [
            { model: SaleItem, as: 'saleItem', attributes: ['productName', 'sku'] },
            { model: InventorySerial, as: 'serial', attributes: ['serialNumber'] }
          ]
        }
      ],
      transaction
    });
  }
  existingIdempotentSaleReturnFindOne(key, transaction) {
    return SaleReturn.findOne({ where: { idempotencyKey: key }, transaction });
  }
  getReturnableSaleSaleFindByPk(saleId) {
    return Sale.findByPk(saleId, {
        include: [{ model: SaleItem, as: 'items' }]
      });
  }
  getReturnableSaleSaleReturnLineFindAll(itemIds) {
    return SaleReturnLine.findAll({ where: { saleItemId: { [Op.in]: itemIds } } });
  }
  getReturnableSaleInventoryEventFindOne(sale) {
    return InventoryEvent.findOne({
        where: { eventType: 'sale', reference: sale.id }
      });
  }
  getReturnableSaleInventoryMovementFindAll(saleEvent) {
    return InventoryMovement.findAll({
        where: { eventId: saleEvent.id, itemType: 'product' },
        include: [{ model: InventorySerial, as: 'serial', attributes: ['serialNumber'] }]
      });
  }
  getReturnableSaleForCustomerCustomerFindOne(userId) {
    return Customer.findOne({ where: { userId, active: true } });
  }
  getReturnableSaleForCustomerSaleFindOne(saleId, customer) {
    return Sale.findOne({
        where: { id: saleId, customerId: customer.id, status: 'done' },
        attributes: ['id']
      });
  }
  listInventoryWarehouseFindAll(branchIds) {
    return InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] });
  }
  listCondition(term, isUuid) {
    return term ? {
        [Op.or]: [
          { reason: { [Op.iLike]: `%${term}%` } },
          ...(isUuid(term) ? [{ id: term }, { saleId: term }] : [])
        ]
      } : {};
  }
  listSaleReturnFindAndCountAll(where, branchIds, warehouseIds, limit, page) {
    return SaleReturn.findAndCountAll({
        where,
        include: [
          { model: Sale, as: 'sale', attributes: ['id', 'total', 'paymentMethod', 'warehouseId'], ...(Array.isArray(branchIds) ? { required: true, where: { warehouseId: { [Op.in]: warehouseIds } } } : {}) },
          {
            model: SaleReturnLine,
            as: 'lines',
            include: [
              { model: SaleItem, as: 'saleItem', attributes: ['productName', 'sku'] },
              { model: InventorySerial, as: 'serial', attributes: ['serialNumber'] }
            ]
          }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  listMineSaleReturnFindAndCountAll(userId, limit, page) {
    return SaleReturn.findAndCountAll({
        include: [
          {
            model: Sale,
            as: 'sale',
            attributes: ['id', 'total', 'paymentMethod', 'userId'],
            where: { userId },
            required: true
          },
          {
            model: SaleReturnLine,
            as: 'lines',
            include: [
              { model: SaleItem, as: 'saleItem', attributes: ['productName', 'sku'] },
              { model: InventorySerial, as: 'serial', attributes: ['serialNumber'] }
            ]
          }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  executeSaleFindByPk(saleId, transaction) {
    return Sale.findByPk(saleId, {
            include: [{ model: SaleItem, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: Sale }
          });
  }
  executeSaleReturnLineFindAll(requestedLines, transaction) {
    return SaleReturnLine.findAll({
            where: { saleItemId: { [Op.in]: requestedLines.map((line) => line.saleItemId) } },
            transaction
          });
  }
  executeInventoryEventFindOne(sale, transaction) {
    return InventoryEvent.findOne({
            where: { eventType: 'sale', reference: sale.id },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  executeInventoryMovementFindAll(saleEvent, transaction) {
    return InventoryMovement.findAll({
            where: { eventId: saleEvent.id, itemType: 'product' },
            include: [{ model: InventorySerial, as: 'serial', attributes: ['id', 'serialNumber'] }],
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  executeSaleReturnFindAll(sale, transaction) {
    return SaleReturn.findAll({
            where: { saleId: sale.id },
            attributes: ['refundAmount'],
            transaction
          });
  }
  executePosGiftCardFindByPk(sale, transaction) {
    return PosGiftCard.findByPk(sale.giftCardId, {
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeSaleReturnCreate(sale, idempotencyKey, requestHash, input, refundPaymentMethod, fromCents, refundAmount, giftCardRefundAmount, storeCreditRefundAmount, refundRevenue, refundTax, restockedCost, actorId, transaction) {
    return SaleReturn.create({
            id: randomUUID(),
            saleId: sale.id,
            idempotencyKey,
            requestHash,
            reason: input.reason,
            refundPaymentMethod,
            refundAmount: fromCents(refundAmount),
            giftCardRefundAmount: fromCents(giftCardRefundAmount),
            storeCreditRefundAmount: fromCents(storeCreditRefundAmount),
            revenueAmount: fromCents(refundRevenue),
            taxAmount: fromCents(refundTax),
            restockedCost: fromCents(restockedCost),
            actorId
          }, { transaction });
  }
  executeSaleReturnLineBulkCreate(linePlans, saleReturn, transaction) {
    return SaleReturnLine.bulkCreate(
            linePlans.map((line) => ({ id: randomUUID(), returnId: saleReturn.id, ...line })),
            { transaction }
          );
  }
  executePosGiftCardTransactionCreate(giftCard, fromCents, giftCardRefundAmount, giftCardBalanceAfter, sale, saleReturn, actorId, transaction) {
    return PosGiftCardTransaction.create({
              id: randomUUID(),
              giftCardId: giftCard.id,
              transactionType: 'refund',
              amount: fromCents(giftCardRefundAmount),
              balanceAfter: fromCents(giftCardBalanceAfter),
              saleId: sale.id,
              saleReturnId: saleReturn.id,
              createdBy: actorId,
              createdAt: new Date()
            }, { transaction });
  }
  executeCustomerFindByPk(sale, transaction) {
    return Customer.findByPk(sale.customerId, {
              transaction,
              lock: transaction.LOCK.UPDATE
            });
  }
  executeCustomerStoreCreditTransactionCreate(customer, fromCents, storeCreditRefundAmount, balanceAfter, saleReturn, actorId, transaction) {
    return CustomerStoreCreditTransaction.create({
              id: randomUUID(),
              customerId: customer.id,
              transactionType: 'credit',
              amount: fromCents(storeCreditRefundAmount),
              balanceAfter: fromCents(balanceAfter),
              saleReturnId: saleReturn.id,
              createdBy: actorId,
              createdAt: new Date()
            }, { transaction });
  }
  createCondition(idempotencyKey, error) {
    return idempotencyKey && error instanceof UniqueConstraintError;
  }
}
