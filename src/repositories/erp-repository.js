import { Op, QueryTypes, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer, Equipment, InventoryLoss, InventoryWarehouse, Product, Purchase, PurchaseItem, RawMaterial,
  Sale, SaleItem, Vendor
} from '../config/models.js';
import { pagedResult, searchWhere } from '../utils/resource-list-query.js';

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
    const branchPurchaseIds = Array.isArray(branchIds) ? await sequelize.query(
      `SELECT DISTINCT e.reference AS id
       FROM inventory_events e JOIN inventory_movements m ON m.event_id = e.id
       JOIN inventory_locations l ON l.id = m.location_id
       JOIN inventory_warehouses w ON w.id = l.warehouse_id
       WHERE e.event_type = 'receipt' AND e.reference IS NOT NULL AND w.branch_id IN (:branchIds)`,
      { replacements: { branchIds }, type: QueryTypes.SELECT }
    ) : null;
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
    const branchLocationIds = Array.isArray(branchIds) ? await sequelize.query(
      `SELECT l.id FROM inventory_locations l JOIN inventory_warehouses w ON w.id = l.warehouse_id
       WHERE w.branch_id IN (:branchIds)`,
      { replacements: { branchIds }, type: QueryTypes.SELECT }
    ) : null;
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
    const branchPurchaseIds = Array.isArray(branchIds) ? await sequelize.query(
      `SELECT DISTINCT e.reference AS id
       FROM inventory_events e
       JOIN inventory_movements m ON m.event_id = e.id
       JOIN inventory_locations l ON l.id = m.location_id
       JOIN inventory_warehouses w ON w.id = l.warehouse_id
       WHERE e.event_type = 'receipt' AND e.reference IS NOT NULL AND w.branch_id IN (:branchIds)`,
      { replacements: { branchIds }, type: QueryTypes.SELECT }
    ) : null;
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
      const materials = await sequelize.query(
        `SELECT rm.id, rm.sku, rm.barcode, rm.name, rm.category, rm.unit,
                rm.unit_cost AS "unitCost", rm.active, COALESCE(SUM(b.on_hand), 0) AS stock,
                COALESCE(SUM(b.on_hand * b.average_cost), 0) AS "branchValue"
         FROM raw_materials rm
         JOIN inventory_balances b ON b.raw_material_id = rm.id AND b.item_type = 'raw-material'
         JOIN inventory_locations l ON l.id = b.location_id
         JOIN inventory_warehouses w ON w.id = l.warehouse_id
         WHERE rm.active = true AND w.branch_id IN (:branchIds)
         GROUP BY rm.id ORDER BY rm.name ASC`,
        { replacements: { branchIds }, type: QueryTypes.SELECT }
      );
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
    const lossIds = Array.isArray(branchIds) ? await sequelize.query(
      `SELECT DISTINCT loss.id
       FROM inventory_losses loss
       JOIN inventory_locations l ON l.id = loss.location_id
       JOIN inventory_warehouses w ON w.id = l.warehouse_id
       WHERE w.branch_id IN (:branchIds)`,
      { replacements: { branchIds }, type: QueryTypes.SELECT }
    ) : null;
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
