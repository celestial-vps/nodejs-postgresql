import { createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { postSaleReturnJournal } from './accounting-service.js';
import { inventoryService } from './inventory-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { SalesReturnDataRepository } from '../repositories/sales-return-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new SalesReturnDataRepository();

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
    giftCardRefundAmount: row.giftCardRefundAmount ?? '0.00',
    storeCreditRefundAmount: row.storeCreditRefundAmount ?? '0.00',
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
  db,
  inventory = inventoryService,
  accountingPoster = postSaleReturnJournal
} = {}) {
  const transactionManager = new TransactionManager(db);
  async function findReturn(id, transaction) {
    return dataRepository.findReturnSaleReturnFindByPk(id, transaction);
  }

  async function existingIdempotent(key, requestHash, transaction) {
    if (!key) return null;
    const existing = await dataRepository.existingIdempotentSaleReturnFindOne(key, transaction);
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already used with a different request');
    }
    return findReturn(existing.id, transaction);
  }

  return {
    async getReturnableSale(saleId) {
      const sale = await dataRepository.getReturnableSaleSaleFindByPk(saleId);
      if (!sale || sale.status !== 'done') {
        throw new AppError(404, 'SALE_NOT_RETURNABLE', 'Transaksi selesai tidak ditemukan');
      }
      const itemIds = sale.items.map((item) => item.id);
      const previousLines = itemIds.length
        ? await dataRepository.getReturnableSaleSaleReturnLineFindAll(itemIds)
        : [];
      const returned = new Map();
      const returnedMovements = new Set();
      for (const line of previousLines) {
        returned.set(line.saleItemId, (returned.get(line.saleItemId) ?? 0) + Number(line.quantity));
        if (line.sourceMovementId) returnedMovements.add(line.sourceMovementId);
      }
      const saleEvent = await dataRepository.getReturnableSaleInventoryEventFindOne(sale);
      const saleMovements = saleEvent ? await dataRepository.getReturnableSaleInventoryMovementFindAll(saleEvent) : [];
      return {
        id: sale.id,
        createdAt: sale.createdAt,
        total: sale.total,
        paymentMethod: sale.paymentMethod,
        giftCardAmount: sale.giftCardAmount ?? '0.00',
        customerId: sale.customerId ?? null,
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

    async getReturnableSaleForCustomer(saleId, userId) {
      const customer = await dataRepository.getReturnableSaleForCustomerCustomerFindOne(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const sale = await dataRepository.getReturnableSaleForCustomerSaleFindOne(saleId, customer);
      if (!sale) throw new AppError(404, 'SALE_NOT_RETURNABLE', 'Transaksi milik pelanggan tidak ditemukan');
      return this.getReturnableSale(saleId);
    },

    async list({ page = 1, limit = 20, search = '', branchIds = null }) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const warehouseIds = Array.isArray(branchIds)
        ? (await dataRepository.listInventoryWarehouseFindAll(branchIds)).map((row) => row.id)
        : null;
      const term = search.trim();
      const where = dataRepository.listCondition(term, isUuid);
      const result = await dataRepository.listSaleReturnFindAndCountAll(where, branchIds, warehouseIds, limit, page);
      return {
        data: result.rows.map(mapReturn),
        pagination: { page, limit, total: result.count }
      };
    },

    async listMine(userId, { page = 1, limit = 20 }) {
      const result = await dataRepository.listMineSaleReturnFindAndCountAll(userId, limit, page);
      return {
        data: result.rows.map(mapReturn),
        pagination: { page, limit, total: result.count }
      };
    },

    async create({ saleId, input, actorId, idempotencyKey, transaction: parentTransaction }) {
      const requestHash = fingerprint(saleId, input);
      const existing = await existingIdempotent(idempotencyKey, requestHash);
      if (existing) return mapReturn(existing);

      try {
        const execute = async (transaction) => {
          const retry = await existingIdempotent(idempotencyKey, requestHash, transaction);
          if (retry) return mapReturn(retry);

          const sale = await dataRepository.executeSaleFindByPk(saleId, transaction);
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
          const previousLines = await dataRepository.executeSaleReturnLineFindAll(requestedLines, transaction);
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

          const saleEvent = await dataRepository.executeInventoryEventFindOne(sale, transaction);
          const saleMovements = saleEvent ? await dataRepository.executeInventoryMovementFindAll(saleEvent, transaction) : [];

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
          const previousReturns = await dataRepository.executeSaleReturnFindAll(sale, transaction);
          const previousRefundAmount = previousReturns.reduce(
            (sum, previousReturn) => sum + toCents(previousReturn.refundAmount),
            0
          );
          const saleTotal = toCents(sale.total);
          if (previousRefundAmount + refundAmount > saleTotal) {
            throw new AppError(409, 'RETURN_REFUND_EXCEEDED', 'Nilai refund melebihi total transaksi yang tersisa');
          }
          const originalGiftCardAmount = toCents(String(sale.giftCardAmount ?? '0'));
          const originalStoreCreditAmount = toCents(String(sale.storeCreditAmount ?? '0'));
          let giftCardRefundAmount = 0;
          let storeCreditRefundAmount = 0;
          if (originalGiftCardAmount > 0 && input.refundPaymentMethod === undefined) {
            const cardRefundBefore = Math.round(originalGiftCardAmount * previousRefundAmount / saleTotal);
            const cardRefundAfter = Math.round(
              originalGiftCardAmount * (previousRefundAmount + refundAmount) / saleTotal
            );
            giftCardRefundAmount = cardRefundAfter - cardRefundBefore;
          }
          if (originalStoreCreditAmount > 0 && input.refundPaymentMethod === undefined) {
            const creditRefundBefore = Math.round(originalStoreCreditAmount * previousRefundAmount / saleTotal);
            const creditRefundAfter = Math.round(
              originalStoreCreditAmount * (previousRefundAmount + refundAmount) / saleTotal
            );
            storeCreditRefundAmount = creditRefundAfter - creditRefundBefore;
          }
          let giftCard;
          let giftCardBalanceAfter = 0;
          if (giftCardRefundAmount > 0) {
            if (!sale.giftCardId) {
              throw new AppError(409, 'GIFT_CARD_REFUND_UNAVAILABLE', 'Gift card transaksi asal tidak tersedia; pilih metode refund lain');
            }
            giftCard = await dataRepository.executePosGiftCardFindByPk(sale, transaction);
            if (!giftCard || giftCard.status === 'void' ||
                (giftCard.expiresAt && new Date(giftCard.expiresAt) <= new Date())) {
              throw new AppError(409, 'GIFT_CARD_REFUND_UNAVAILABLE', 'Gift card transaksi asal tidak aktif atau kedaluwarsa; pilih metode refund lain');
            }
            giftCardBalanceAfter = toCents(giftCard.balance) + giftCardRefundAmount;
            if (giftCardBalanceAfter > toCents(giftCard.initialBalance)) {
              throw new AppError(409, 'GIFT_CARD_BALANCE_LIMIT', 'Refund melebihi saldo maksimum gift card');
            }
          }
          if (input.refundPaymentMethod === 'store_credit') {
            if (!sale.customerId) {
              throw new AppError(409, 'STORE_CREDIT_CUSTOMER_REQUIRED', 'Retur store credit memerlukan transaksi dengan pelanggan terdaftar');
            }
            storeCreditRefundAmount = refundAmount;
          }
          const refundPaymentMethod = input.refundPaymentMethod ??
            (storeCreditRefundAmount === refundAmount && storeCreditRefundAmount > 0
              ? 'store_credit'
              : giftCardRefundAmount === refundAmount && giftCardRefundAmount > 0
                ? 'gift_card'
                : sale.paymentMethod);
          if (sale.paymentMethod === 'mixed' && input.refundPaymentMethod === undefined &&
              storeCreditRefundAmount === 0 && giftCardRefundAmount === 0) {
            throw new AppError(400, 'REFUND_METHOD_REQUIRED', 'Pilih metode untuk mengembalikan pembayaran transaksi campuran');
          }
          const saleReturn = await dataRepository.executeSaleReturnCreate(sale, idempotencyKey, requestHash, input, refundPaymentMethod, fromCents, refundAmount, giftCardRefundAmount, storeCreditRefundAmount, refundRevenue, refundTax, restockedCost, actorId, transaction);
          await dataRepository.executeSaleReturnLineBulkCreate(linePlans, saleReturn, transaction);
          if (giftCardRefundAmount > 0) {
            await records.update(giftCard, {
              balance: fromCents(giftCardBalanceAfter),
              status: 'active'
            }, { transaction });
            await dataRepository.executePosGiftCardTransactionCreate(giftCard, fromCents, giftCardRefundAmount, giftCardBalanceAfter, sale, saleReturn, actorId, transaction);
          }
          if (storeCreditRefundAmount > 0) {
            const customer = await dataRepository.executeCustomerFindByPk(sale, transaction);
            if (!customer || !customer.active) {
              throw new AppError(409, 'STORE_CREDIT_CUSTOMER_UNAVAILABLE', 'Akun pelanggan untuk store credit tidak tersedia');
            }
            const balanceAfter = toCents(String(customer.storeCreditBalance ?? '0')) + storeCreditRefundAmount;
            await records.update(customer, { storeCreditBalance: fromCents(balanceAfter) }, { transaction });
            await dataRepository.executeCustomerStoreCreditTransactionCreate(customer, fromCents, storeCreditRefundAmount, balanceAfter, saleReturn, actorId, transaction);
          }
          await inventory.restorePosSaleReturn({
            returnId: saleReturn.id,
            actorId,
            allocations: inventoryAllocations
          }, transaction);
          await accountingPoster(saleReturn, transaction);
          return mapReturn(await findReturn(saleReturn.id, transaction));
        };
        return parentTransaction ? await execute(parentTransaction) : await transactionManager.run(execute);
      } catch (error) {
        if (dataRepository.createCondition(idempotencyKey, error)) {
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
export const getReturnableSaleForCustomer = (...args) => salesReturnService.getReturnableSaleForCustomer(...args);
export const listSalesReturns = (...args) => salesReturnService.list(...args);
export const listMySalesReturns = (...args) => salesReturnService.listMine(...args);
export const createSalesReturn = (...args) => salesReturnService.create(...args);
