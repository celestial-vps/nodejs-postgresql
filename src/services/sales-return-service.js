import { createHash, randomUUID } from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  InventoryEvent,
  InventoryMovement,
  InventorySerial,
  Sale,
  SaleItem,
  SaleReturn,
  SaleReturnLine
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { postSaleReturnJournal } from './accounting-service.js';
import { inventoryService } from './inventory-service.js';

const toCents = (amount) => Math.round(Number(amount) * 100);
const fromCents = (amount) => (amount / 100).toFixed(2);
const amountForQuantity = (unitCost, quantity) => Math.round(toCents(unitCost) * quantity);
const fingerprint = (saleId, input) => createHash('sha256')
  .update(JSON.stringify({ saleId, input }))
  .digest('hex');
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function allocateCents(total, rows, weightFor) {
  if (!rows.length || total <= 0) return new Map(rows.map((row) => [row.id, 0]));
  const weights = rows.map((row) => Math.max(0, Number(weightFor(row))));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  if (!weightTotal) return new Map(rows.map((row) => [row.id, 0]));
  const parts = rows.map((row, index) => {
    const raw = total * weights[index] / weightTotal;
    return { id: row.id, cents: Math.floor(raw), remainder: raw - Math.floor(raw) };
  });
  let remaining = total - parts.reduce((sum, part) => sum + part.cents, 0);
  parts.sort((left, right) => right.remainder - left.remainder || left.id.localeCompare(right.id));
  for (let index = 0; index < remaining; index += 1) parts[index % parts.length].cents += 1;
  return new Map(parts.map((part) => [part.id, part.cents]));
}

function allocateProportionally(total, oldQuantity, quantity, originalQuantity) {
  const before = Math.round(total * oldQuantity / originalQuantity);
  const after = Math.round(total * (oldQuantity + quantity) / originalQuantity);
  return after - before;
}

function mapReturn(returnRow) {
  const row = returnRow.get({ plain: true });
  return {
    id: row.id,
    saleId: row.saleId,
    reason: row.reason,
    refundPaymentMethod: row.refundPaymentMethod,
    refundAmount: row.refundAmount,
    revenueAmount: row.revenueAmount,
    taxAmount: row.taxAmount,
    restockedCost: row.restockedCost,
    actorId: row.actorId,
    createdAt: row.createdAt,
    sale: row.sale ? { id: row.sale.id, total: row.sale.total, paymentMethod: row.sale.paymentMethod } : undefined,
    lines: (row.lines ?? []).map((line) => ({
      id: line.id,
      saleItemId: line.saleItemId,
      productName: line.saleItem?.productName,
      sku: line.saleItem?.sku,
      quantity: line.quantity,
      restocked: line.restocked,
      revenueAmount: line.revenueAmount,
      taxAmount: line.taxAmount,
      costAmount: line.costAmount,
      serialNumber: line.serial?.serialNumber ?? null
    }))
  };
}

export function createSalesReturnService({
  db = sequelize,
  inventory = inventoryService,
  accountingPoster = postSaleReturnJournal
} = {}) {
  async function findReturn(id, transaction) {
    return SaleReturn.findByPk(id, {
      include: [
        { model: Sale, as: 'sale', attributes: ['id', 'total', 'paymentMethod'] },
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

  async function existingIdempotent(key, requestHash, transaction) {
    if (!key) return null;
    const existing = await SaleReturn.findOne({ where: { idempotencyKey: key }, transaction });
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already used with a different request');
    }
    return findReturn(existing.id, transaction);
  }

  return {
    async getReturnableSale(saleId) {
      const sale = await Sale.findByPk(saleId, {
        include: [{ model: SaleItem, as: 'items' }]
      });
      if (!sale || sale.status !== 'done') {
        throw new AppError(404, 'SALE_NOT_RETURNABLE', 'Transaksi selesai tidak ditemukan');
      }
      const itemIds = sale.items.map((item) => item.id);
      const previousLines = itemIds.length
        ? await SaleReturnLine.findAll({ where: { saleItemId: { [Op.in]: itemIds } } })
        : [];
      const returned = new Map();
      const returnedMovements = new Set();
      for (const line of previousLines) {
        returned.set(line.saleItemId, (returned.get(line.saleItemId) ?? 0) + Number(line.quantity));
        if (line.sourceMovementId) returnedMovements.add(line.sourceMovementId);
      }
      const saleEvent = await InventoryEvent.findOne({
        where: { eventType: 'sale', reference: sale.id }
      });
      const saleMovements = saleEvent ? await InventoryMovement.findAll({
        where: { eventId: saleEvent.id, itemType: 'product' },
        include: [{ model: InventorySerial, as: 'serial', attributes: ['serialNumber'] }]
      }) : [];
      return {
        id: sale.id,
        createdAt: sale.createdAt,
        total: sale.total,
        paymentMethod: sale.paymentMethod,
        items: sale.items.map((item) => {
          const returnedQuantity = returned.get(item.id) ?? 0;
          return {
            id: item.id,
            productName: item.productName,
            sku: item.sku,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            returnedQuantity,
            returnableQuantity: Math.max(0, item.quantity - returnedQuantity),
            requiresSerials: saleMovements.some((movement) =>
              movement.productId === item.productId && Boolean(movement.serialId)
            ),
            returnableSerialNumbers: saleMovements
              .filter((movement) =>
                movement.productId === item.productId &&
                movement.serialId &&
                !returnedMovements.has(movement.id)
              )
              .map((movement) => movement.serial?.serialNumber)
              .filter(Boolean)
          };
        })
      };
    },

    async list({ page = 1, limit = 20, search = '' }) {
      const term = search.trim();
      const where = term ? {
        [Op.or]: [
          { reason: { [Op.iLike]: `%${term}%` } },
          ...(isUuid(term) ? [{ id: term }, { saleId: term }] : [])
        ]
      } : {};
      const result = await SaleReturn.findAndCountAll({
        where,
        include: [
          { model: Sale, as: 'sale', attributes: ['id', 'total', 'paymentMethod'] },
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
      return {
        data: result.rows.map(mapReturn),
        pagination: { page, limit, total: result.count }
      };
    },

    async create({ saleId, input, actorId, idempotencyKey }) {
      const requestHash = fingerprint(saleId, input);
      const existing = await existingIdempotent(idempotencyKey, requestHash);
      if (existing) return mapReturn(existing);

      try {
        return await db.transaction(async (transaction) => {
          const retry = await existingIdempotent(idempotencyKey, requestHash, transaction);
          if (retry) return mapReturn(retry);

          const sale = await Sale.findByPk(saleId, {
            include: [{ model: SaleItem, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: Sale }
          });
          if (!sale || sale.status !== 'done') {
            throw new AppError(404, 'SALE_NOT_RETURNABLE', 'Transaksi selesai tidak ditemukan');
          }
          const saleItems = sale.items;
          const itemsById = new Map(saleItems.map((item) => [item.id, item]));
          const requestedLines = input.items.map((line) => {
            const saleItem = itemsById.get(line.saleItemId);
            if (!saleItem) throw new AppError(400, 'INVALID_RETURN_ITEM', 'Barang tidak termasuk dalam transaksi ini');
            return { ...line, saleItem };
          });
          const previousLines = await SaleReturnLine.findAll({
            where: { saleItemId: { [Op.in]: requestedLines.map((line) => line.saleItemId) } },
            transaction
          });
          const returnedByItem = new Map();
          const returnedByMovement = new Map();
          for (const line of previousLines) {
            returnedByItem.set(line.saleItemId, (returnedByItem.get(line.saleItemId) ?? 0) + Number(line.quantity));
            if (line.sourceMovementId) {
              returnedByMovement.set(line.sourceMovementId, (returnedByMovement.get(line.sourceMovementId) ?? 0) + Number(line.quantity));
            }
          }
          for (const line of requestedLines) {
            const alreadyReturned = returnedByItem.get(line.saleItemId) ?? 0;
            if (line.quantity > Number(line.saleItem.quantity) - alreadyReturned) {
              throw new AppError(409, 'RETURN_QUANTITY_EXCEEDED', `Jumlah retur ${line.saleItem.productName} melebihi sisa yang dapat diretur`);
            }
          }

          const saleEvent = await InventoryEvent.findOne({
            where: { eventType: 'sale', reference: sale.id },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          const saleMovements = saleEvent ? await InventoryMovement.findAll({
            where: { eventId: saleEvent.id, itemType: 'product' },
            include: [{ model: InventorySerial, as: 'serial', attributes: ['id', 'serialNumber'] }],
            transaction,
            lock: transaction.LOCK.UPDATE
          }) : [];

          const saleItemWeights = allocateCents(
            toCents(sale.discountAmount),
            saleItems,
            (item) => toCents(item.lineTotal)
          );
          const netByItem = new Map(saleItems.map((item) => [
            item.id,
            toCents(item.lineTotal) - (saleItemWeights.get(item.id) ?? 0)
          ]));
          const taxByItem = allocateCents(toCents(sale.taxAmount), saleItems, (item) => netByItem.get(item.id));
          const linePlans = [];
          const inventoryAllocations = [];
          let refundRevenue = 0;
          let refundTax = 0;
          let restockedCost = 0;

          for (const line of requestedLines) {
            const item = line.saleItem;
            const priorQuantity = returnedByItem.get(item.id) ?? 0;
            const revenueCents = allocateProportionally(
              netByItem.get(item.id) ?? 0, priorQuantity, line.quantity, Number(item.quantity)
            );
            const taxCents = allocateProportionally(
              taxByItem.get(item.id) ?? 0, priorQuantity, line.quantity, Number(item.quantity)
            );
            refundRevenue += revenueCents;
            refundTax += taxCents;

            const itemMovements = saleMovements.filter((movement) => movement.productId === item.productId);
            const serialMovements = itemMovements.filter((movement) => movement.serialId);
            let allocations = [];
            if (serialMovements.length) {
              if (!line.serialNumbers || line.serialNumbers.length !== line.quantity) {
                throw new AppError(400, 'RETURN_SERIALS_REQUIRED', 'Pilih nomor seri yang dikembalikan untuk setiap unit');
              }
              const bySerial = new Map(serialMovements.map((movement) => [movement.serial?.serialNumber, movement]));
              allocations = line.serialNumbers.map((serialNumber) => {
                const movement = bySerial.get(serialNumber);
                if (!movement) throw new AppError(400, 'RETURN_SERIAL_NOT_SOLD', 'Nomor seri bukan bagian dari penjualan ini');
                if (returnedByMovement.has(movement.id)) {
                  throw new AppError(409, 'RETURN_SERIAL_ALREADY_RETURNED', 'Nomor seri ini sudah pernah diretur');
                }
                return { movement, quantity: 1 };
              });
            } else if (line.serialNumbers?.length) {
              throw new AppError(400, 'RETURN_SERIALS_NOT_ALLOWED', 'Penjualan ini tidak menggunakan nomor seri');
            } else if (line.restock) {
              let remaining = line.quantity;
              for (const movement of itemMovements.filter((row) => !row.serialId)) {
                const available = Math.abs(Number(movement.quantityDelta)) -
                  (returnedByMovement.get(movement.id) ?? 0);
                const quantity = Math.min(remaining, Math.max(0, available));
                if (quantity > 0) {
                  allocations.push({ movement, quantity });
                  remaining -= quantity;
                }
                if (!remaining) break;
              }
              if (remaining > 0) {
                throw new AppError(409, 'RETURN_STOCK_HISTORY_MISSING', 'Mutasi stok asal tidak mencukupi untuk retur ke persediaan');
              }
            } else {
              allocations = [{ movement: null, quantity: line.quantity }];
            }

            const componentRows = allocations.map((allocation) => ({
              id: allocation.movement?.id ?? item.id,
              quantity: allocation.quantity
            }));
            const revenueParts = allocateCents(revenueCents, componentRows, (row) => row.quantity);
            const taxParts = allocateCents(taxCents, componentRows, (row) => row.quantity);
            for (const allocation of allocations) {
              const movement = allocation.movement;
              const revenueAmount = revenueParts.get(movement?.id ?? item.id) ?? 0;
              const taxAmount = taxParts.get(movement?.id ?? item.id) ?? 0;
              const costAmount = amountForQuantity(item.costPrice, allocation.quantity);
              const restock = Boolean(line.restock);
              if (restock) restockedCost += costAmount;
              linePlans.push({
                saleItemId: item.id,
                sourceMovementId: movement?.id ?? null,
                serialId: movement?.serialId ?? null,
                quantity: allocation.quantity,
                restocked: restock,
                revenueAmount: fromCents(revenueAmount),
                taxAmount: fromCents(taxAmount),
                costAmount: fromCents(costAmount)
              });
              if (movement) {
                inventoryAllocations.push({
                  itemId: item.productId,
                  locationId: movement.locationId,
                  lotId: movement.lotId,
                  serialId: movement.serialId,
                  quantity: allocation.quantity,
                  unitCost: movement.unitCost,
                  restock
                });
              }
            }
          }

          const refundAmount = refundRevenue + refundTax;
          const saleReturn = await SaleReturn.create({
            id: randomUUID(),
            saleId: sale.id,
            idempotencyKey,
            requestHash,
            reason: input.reason,
            refundPaymentMethod: input.refundPaymentMethod ?? sale.paymentMethod,
            refundAmount: fromCents(refundAmount),
            revenueAmount: fromCents(refundRevenue),
            taxAmount: fromCents(refundTax),
            restockedCost: fromCents(restockedCost),
            actorId
          }, { transaction });
          await SaleReturnLine.bulkCreate(
            linePlans.map((line) => ({ id: randomUUID(), returnId: saleReturn.id, ...line })),
            { transaction }
          );
          await inventory.restorePosSaleReturn({
            returnId: saleReturn.id,
            actorId,
            allocations: inventoryAllocations
          }, transaction);
          await accountingPoster(saleReturn, transaction);
          return mapReturn(await findReturn(saleReturn.id, transaction));
        });
      } catch (error) {
        if (idempotencyKey && error instanceof UniqueConstraintError) {
          const duplicate = await existingIdempotent(idempotencyKey, requestHash);
          if (duplicate) return mapReturn(duplicate);
        }
        throw error;
      }
    }
  };
}

const salesReturnService = createSalesReturnService();
export const getReturnableSale = (...args) => salesReturnService.getReturnableSale(...args);
export const listSalesReturns = (...args) => salesReturnService.list(...args);
export const createSalesReturn = (...args) => salesReturnService.create(...args);
