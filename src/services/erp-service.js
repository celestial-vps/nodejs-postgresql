import { ErpRepository } from '../repositories/erp-repository.js';
import { AppError } from '../utils/errors.js';
import { postInventoryLossJournal, postPurchaseJournal } from './accounting-service.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const repository = new ErpRepository();
const cents = (amount) => Math.round(Number(amount) * 100);
const money = (amountCents) => (amountCents / 100).toFixed(2);
const amountForQuantity = (unitCost, quantity) => Math.round(cents(unitCost) * Number(quantity));
const dateBounds = ({ from, to }) => ({
  start: new Date(`${from}T00:00:00.000Z`),
  end: new Date(`${to}T00:00:00.000Z`).getTime() + 86400000
});

export function createErpService({
  db,
  repo = repository,
  accountingPoster = postPurchaseJournal,
  inventoryLossAccountingPoster = postInventoryLossJournal,
  inventory = defaultInventoryService
} = {}) {
  const transactionManager = new TransactionManager(db);
  return {
    async listPurchases(query, branchIds = null) {
      const result = await repo.listPurchases(query, branchIds);
      if (Array.isArray(result)) return result.map((purchase) => purchaseDto(purchase));
      return {
        ...result,
        data: result.data.map((purchase) => purchaseDto(purchase))
      };
    },

    async createPurchase(input, actorId = null, branchIds = null) {
      return transactionManager.run(async (transaction) => {
        const vendor = await repo.findVendor(input.vendorId, transaction);
        if (!vendor || !vendor.active) throw new AppError(400, 'INVALID_VENDOR', 'Vendor does not exist or is inactive');
        const quantities = [...new Set(input.items.map((item) => item.rawMaterialId))];
        const materials = await repo.findMaterials(quantities, transaction);
        if (materials.length !== quantities.length) throw new AppError(400, 'INVALID_RAW_MATERIAL', 'One or more raw materials do not exist or are inactive');
        const byId = new Map(materials.map((material) => [material.id, material]));
        let totalCents = 0;
        const lines = input.items.map((item) => {
          const material = byId.get(item.rawMaterialId);
          const lineCents = amountForQuantity(item.unitCost, item.quantity);
          totalCents += lineCents;
          return {
            rawMaterialId: material.id, materialName: material.name, sku: material.sku,
            quantity: item.quantity, unitCost: item.unitCost, lineTotal: money(lineCents),
            lotNumber: item.lotNumber ?? null, expiryDate: item.expiryDate ?? null
          };
        });
        const purchase = await repo.createPurchase({
          purchase: {
            vendorId: vendor.id, purchaseDate: input.purchaseDate,
            invoiceNumber: input.invoiceNumber ?? null, notes: input.notes ?? null,
            total: money(totalCents)
          },
          items: lines
        }, transaction);
        await inventory.receive({
          eventType: 'receipt',
          reference: purchase.id,
          notes: `Purchase ${purchase.id}`,
          occurredAt: input.purchaseDate,
          locationId: input.locationId,
          accountingManaged: true,
          lines: input.items.map((item) => ({
            itemType: 'raw-material',
            itemId: item.rawMaterialId,
            quantity: item.quantity,
            unitCost: item.unitCost,
            lotNumber: item.lotNumber,
            expiryDate: item.expiryDate,
            serialNumbers: item.serialNumbers ?? []
          }))
        }, actorId, transaction, branchIds);
        await accountingPoster(purchase, transaction);
        return purchaseDto(purchase);
      });
    },

    async listLosses(query, branchIds = null) {
      const result = await repo.listLosses(query, branchIds);
      const data = (Array.isArray(result) ? result : result.data).map(inventoryLossDto);
      return Array.isArray(result) ? data : { ...result, data };
    },

    async createLoss(input, actorId, existingTransaction, branchIds = null) {
      if (input.inventoryType === 'product' && !Number.isInteger(Number(input.quantity))) {
        throw new AppError(400, 'INVALID_QUANTITY', 'Product quantities must be whole numbers');
      }
      const createInTransaction = async (transaction) => {
        const inventoryResult = await inventory.writeOff(input, actorId, transaction, branchIds);
        const loss = await repo.createLoss({
          ...input, actorId, inventoryManaged: true,
          locationId: inventoryResult.locationId,
          unitCost: inventoryResult.unitCost, totalCost: inventoryResult.totalCost
        }, transaction);
        if (loss.missing) throw new AppError(400, 'INVALID_INVENTORY_ITEM', 'Inventory item does not exist or is inactive');
        if (loss.insufficient) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Write-off quantity exceeds available stock');
        await inventoryLossAccountingPoster(loss, transaction);
        return inventoryLossDto(loss);
      };
      return existingTransaction ? createInTransaction(existingTransaction) : transactionManager.run(createInTransaction);
    },

    async reportSales(range) {
      const { start, end } = dateBounds(range);
      const rows = await repo.listSales(start, new Date(end), range.branchIds ?? null);
      const data = rows.map((sale) => ({
        id: sale.id, date: sale.createdAt, customerId: sale.customerId,
        customerName: sale.customer?.name ?? null, total: sale.total, status: sale.status
      }));
      return {
        from: range.from, to: range.to,
        totalRevenue: money(rows.reduce((sum, sale) => sum + cents(sale.total), 0)),
        transactionCount: rows.length, data
      };
    },

    async reportPurchases(range) {
      const { start, end } = dateBounds(range);
      const rows = await repo.listPurchasesBetween(start, new Date(end), range.branchIds ?? null);
      const data = rows.map((purchase) => purchaseDto(purchase));
      return {
        from: range.from, to: range.to,
        totalPurchases: money(rows.reduce((sum, purchase) => sum + cents(purchase.total), 0)),
        purchaseCount: rows.length, data
      };
    },

    async reportRawMaterials(branchIds = null) {
      const [materials] = await repo.listReportInventory(branchIds);
      const data = materials.map((item) => ({
        ...(item.get ? item.get({ plain: true }) : item),
        totalValue: item.branchValue ?? money(amountForQuantity(item.unitCost, item.stock))
      }));
      return { data, totalValue: money(data.reduce((sum, item) => sum + cents(item.totalValue), 0)) };
    },

    async reportEquipment(branchIds = null) {
      const [, equipment] = await repo.listReportInventory(branchIds);
      const data = equipment.map((item) => ({
        ...item.get({ plain: true }), totalValue: item.status === 'disposed' ? '0.00' : item.purchaseCost
      }));
      return { data, totalValue: money(data.reduce((sum, item) => sum + cents(item.totalValue), 0)) };
    },

    async reportProfitLoss(range) {
      const { start, end } = dateBounds(range);
      const { sales, losses } = await repo.profitLoss(start, new Date(end), range.branchIds ?? null);
      const revenueCents = sales.reduce((sum, sale) => sum + cents(sale.total), 0);
      const cogsCents = sales.reduce((sum, sale) => sum + sale.items.reduce(
        (itemSum, item) => itemSum + amountForQuantity(item.costPrice, item.quantity), 0
      ), 0);
      const writeOffsCents = losses.reduce((sum, loss) => sum + cents(loss.totalCost), 0);
      const grossProfitCents = revenueCents - cogsCents;
      return {
        from: range.from, to: range.to, revenue: money(revenueCents), cogs: money(cogsCents),
        writeOffs: money(writeOffsCents), grossProfit: money(grossProfitCents),
        netProfit: money(grossProfitCents - writeOffsCents)
      };
    }
  };
}

function inventoryLossDto(loss) {
  const row = loss.get ? loss.get({ plain: true }) : loss;
  return {
    id: row.id,
    inventoryType: row.inventoryType,
    productId: row.productId ?? null,
    rawMaterialId: row.rawMaterialId ?? null,
    itemName: row.itemName,
    quantity: row.quantity,
    reason: row.reason,
    occurredAt: row.occurredAt,
    unitCost: row.unitCost,
    totalCost: row.totalCost,
    notes: row.notes ?? null
  };
}

function purchaseDto(purchase) {
  const row = purchase.get ? purchase.get({ plain: true }) : purchase;
  return {
    id: row.id, vendorId: row.vendorId, vendorName: row.Vendor?.name ?? null,
    purchaseDate: row.purchaseDate, invoiceNumber: row.invoiceNumber, total: row.total,
    notes: row.notes, items: (row.items ?? []).map((item) => ({
      id: item.id, rawMaterialId: item.rawMaterialId, materialName: item.materialName, sku: item.sku,
      quantity: item.quantity, unitCost: item.unitCost, lineTotal: item.lineTotal,
      lotNumber: item.lotNumber ?? null, expiryDate: item.expiryDate ?? null
    })), createdAt: row.createdAt
  };
}

export const erpService = createErpService();
