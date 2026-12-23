import { Op, col, fn, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer, Equipment, InventoryBalance, InventoryEvent, InventoryLocation, InventoryLoss, InventoryMovement, InventoryWarehouse, Product, Purchase,
  PurchaseItem, RawMaterial, Sale, SaleItem, Vendor
} from '../config/models.js';
import { pagedResult, searchWhere } from './resource-list-query.js';

/** Inner join from a location to its warehouse, limited to the given branches. */
const warehouseInBranches = (branchIds) => ({ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } });

/** Purchase ids (receipt references) received into locations of the given branches, as `[{ id }]`. */
async function receiptReferencesInBranches(branchIds) {
  const movements = await InventoryMovement.findAll({
    attributes: [[col('event.reference'), 'reference']],
    include: [
      { model: InventoryEvent, as: 'event', attributes: [], required: true, where: { eventType: 'receipt', reference: { [Op.ne]: null } } },
      { model: InventoryLocation, as: 'location', attributes: [], required: true, include: [warehouseInBranches(branchIds)] }
    ],
    raw: true
  });
  // Receipts of other documents (e.g. production) carry non-UUID references; only purchase ids can match a purchase.
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return [...new Set(movements.map((row) => row.reference))].filter((reference) => uuid.test(reference)).map((id) => ({ id }));
}

/** Ids of the inventory locations in the given branches, as `[{ id }]`. */
function locationsInBranches(branchIds) {
  return InventoryLocation.findAll({ attributes: ['id'], include: [warehouseInBranches(branchIds)], raw: true });
}

export class ErpRepository {
  async createPurchase({ purchase, items }, transaction) {
    const created = await Purchase.create(purchase, { transaction });
    await PurchaseItem.bulkCreate(items.map((item) => ({ ...item, purchaseId: created.id })), { transaction });
    return this.findPurchase(created.id, transaction);
  }

  findPurchase(id, transaction) {
    return Purchase.findByPk(id, {
      transaction,
      include: [
        { model: Vendor, attributes: ['name'] },
        { model: PurchaseItem, as: 'items' }
      ]
    });
  }

  async listPurchases(query, branchIds = null) {
    const options = {
      include: [{ model: Vendor, attributes: ['name'] }, { model: PurchaseItem, as: 'items' }],
      order: [[
        ['purchaseDate', 'total', 'invoiceNumber'].includes(query?.sortBy) ? query.sortBy : 'purchaseDate',
        (query?.sortOrder || 'desc').toUpperCase()
      ], ['createdAt', 'DESC']]
    };
    if (Array.isArray(branchIds) && branchIds.length === 0) return query ? { data: [], pagination: { page: query.page, limit: query.limit, total: 0 } } : [];
    const branchPurchaseIds = Array.isArray(branchIds) ? await receiptReferencesInBranches(branchIds) : null;
    if (Array.isArray(branchIds) && !branchPurchaseIds.length) return query ? { data: [], pagination: { page: query.page, limit: query.limit, total: 0 } } : [];
    const where = {
      ...(query ? searchWhere(query.search, ['invoiceNumber', 'notes', '$Vendor.name$']) : {}),
      ...(branchPurchaseIds ? { id: { [Op.in]: branchPurchaseIds.map(({ id }) => id) } } : {})
    };
    if (!query) return Purchase.findAll({ ...options, where });
    return Purchase.findAndCountAll({
      ...options,
      where,
      distinct: true,
      limit: query.limit,
      offset: (query.page - 1) * query.limit
    }).then((result) => pagedResult(result, query));
  }

  async listLosses(query, branchIds = null) {
    const options = {
      order: [[
        ['occurredAt', 'totalCost', 'quantity', 'itemName', 'reason'].includes(query?.sortBy)
          ? query.sortBy
          : 'occurredAt',
        (query?.sortOrder || 'desc').toUpperCase()
      ], ['createdAt', 'DESC']]
    };
    if (Array.isArray(branchIds) && branchIds.length === 0) return query ? { data: [], pagination: { page: query.page, limit: query.limit, total: 0 } } : [];
    const branchLocationIds = Array.isArray(branchIds) ? await locationsInBranches(branchIds) : null;
    const where = {
      ...(query ? searchWhere(query.search, ['itemName', 'inventoryType', 'reason', 'notes']) : {}),
      ...(branchLocationIds ? { locationId: { [Op.in]: branchLocationIds.map(({ id }) => id) } } : {})
    };
    if (!query) return InventoryLoss.findAll({ ...options, where });
    return InventoryLoss.findAndCountAll({
      ...options,
      where,
      limit: query.limit,
      offset: (query.page - 1) * query.limit
    }).then((result) => pagedResult(result, query));
  }

  async createLoss(values, transaction) {
    const Model = values.inventoryType === 'product' ? Product : RawMaterial;
    const id = values.productId ?? values.rawMaterialId;
    const item = await Model.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!item || !item.active) return { missing: true };
    const quantity = Number(values.quantity);
    const {
      inventoryManaged = false,
      unitCost: suppliedUnitCost,
      totalCost: suppliedTotalCost,
      ...lossValues
    } = values;
    if (!inventoryManaged && Number(item.stock) < quantity) return { insufficient: true };
    const unitCost = suppliedUnitCost ?? (values.inventoryType === 'product' ? item.costPrice : item.unitCost);
    const totalCost = suppliedTotalCost ??
      (Math.round(Number(unitCost) * 100 * quantity) / 100).toFixed(2);
    if (!inventoryManaged) await item.update({ stock: Number(item.stock) - quantity }, { transaction });
    return InventoryLoss.create({ ...lossValues, itemName: item.name, unitCost, totalCost }, { transaction });
  }

  async listSales(start, end, branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return [];
    return Sale.findAll({
      where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end } },
      include: [
        { model: SaleItem, as: 'items' },
        { model: Customer, as: 'customer', attributes: ['name'] },
        ...(Array.isArray(branchIds) ? [{
          model: InventoryWarehouse,
          as: 'warehouse',
          attributes: [],
          required: true,
          where: { branchId: { [Op.in]: branchIds } }
        }] : [])
      ],
      order: [['createdAt', 'ASC']]
    });
  }

  async listPurchasesBetween(start, end, branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return [];
    const branchPurchaseIds = Array.isArray(branchIds) ? await receiptReferencesInBranches(branchIds) : null;
    if (Array.isArray(branchIds) && !branchPurchaseIds.length) return [];
    return Purchase.findAll({
      where: {
        purchaseDate: { [Op.gte]: start, [Op.lt]: end },
        ...(branchPurchaseIds ? { id: { [Op.in]: branchPurchaseIds.map(({ id }) => id) } } : {})
      },
      include: [{ model: Vendor, attributes: ['name'] }, { model: PurchaseItem, as: 'items' }],
      order: [['purchaseDate', 'ASC']]
    });
  }

  async listReportInventory(branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return [[], []];
    if (Array.isArray(branchIds)) {
      // Active raw materials stocked in the branches, with their branch stock and value.
      const materials = await RawMaterial.findAll({
        attributes: ['id', 'sku', 'barcode', 'name', 'category', 'unit', 'unitCost', 'active',
          [fn('COALESCE', fn('SUM', col('inventoryBalances.on_hand')), 0), 'stock'],
          [fn('COALESCE', fn('SUM', literal('"inventoryBalances"."on_hand" * "inventoryBalances"."average_cost"')), 0), 'branchValue']],
        include: [{
          model: InventoryBalance, as: 'inventoryBalances', attributes: [], required: true, where: { itemType: 'raw-material' },
          include: [{ model: InventoryLocation, as: 'location', attributes: [], required: true, include: [warehouseInBranches(branchIds)] }]
        }],
        where: { active: true }, group: [col('RawMaterial.id')], order: [['name', 'ASC']], subQuery: false, raw: true
      });
      const equipment = await Equipment.findAll({ where: { active: true, branchId: { [Op.in]: branchIds } }, order: [['name', 'ASC']] });
      return [materials, equipment];
    }
    return Promise.all([
      RawMaterial.findAll({ where: { active: true }, order: [['name', 'ASC']] }),
      Equipment.findAll({ where: { active: true }, order: [['name', 'ASC']] })
    ]);
  }

  async profitLoss(start, end, branchIds = null) {
    if (Array.isArray(branchIds) && branchIds.length === 0) return { sales: [], losses: [] };
    const sales = await Sale.findAll({
      where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end } },
      include: [
        { model: SaleItem, as: 'items' },
        ...(Array.isArray(branchIds) ? [{ model: InventoryWarehouse, as: 'warehouse', attributes: [], required: true,
          where: { branchId: { [Op.in]: branchIds } } }] : [])
      ]
    });
    const lossIds = Array.isArray(branchIds) ? await InventoryLoss.findAll({
      attributes: ['id'],
      include: [{ model: InventoryLocation, as: 'location', attributes: [], required: true, include: [warehouseInBranches(branchIds)] }],
      raw: true
    }) : null;
    const losses = Array.isArray(branchIds) && !lossIds.length ? [] : await InventoryLoss.findAll({
      where: { occurredAt: { [Op.gte]: start, [Op.lt]: end },
        ...(Array.isArray(branchIds) ? { id: { [Op.in]: lossIds.map(({ id }) => id) } } : {}) }
    });
    return { sales, losses };
  }

  async addMaterialStock(id, quantity, unitCost, transaction) {
    await RawMaterial.update({
      stock: literal(`"stock" + ${Number(quantity).toFixed(3)}`),
      unitCost
    }, { where: { id }, transaction });
  }

  async findMaterials(ids, transaction) {
    return RawMaterial.findAll({
      where: { id: { [Op.in]: ids }, active: true },
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
  }

  async findVendor(id, transaction) {
    return Vendor.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  }
}
