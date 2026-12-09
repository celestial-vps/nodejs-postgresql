import { Op, literal } from 'sequelize';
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

  listPurchases(query) {
    const options = {
      include: [{ model: Vendor, attributes: ['name'] }, { model: PurchaseItem, as: 'items' }],
      order: [[
        ['purchaseDate', 'total', 'invoiceNumber'].includes(query?.sortBy) ? query.sortBy : 'purchaseDate',
        (query?.sortOrder || 'desc').toUpperCase()
      ], ['createdAt', 'DESC']]
    };
    if (!query) return Purchase.findAll(options);
    const where = searchWhere(query.search, ['invoiceNumber', 'notes', '$Vendor.name$']);
    return Purchase.findAndCountAll({
      ...options,
      where,
      distinct: true,
      limit: query.limit,
      offset: (query.page - 1) * query.limit
    }).then((result) => pagedResult(result, query));
  }

  listLosses(query) {
    const options = {
      order: [[
        ['occurredAt', 'totalCost', 'quantity', 'itemName', 'reason'].includes(query?.sortBy)
          ? query.sortBy
          : 'occurredAt',
        (query?.sortOrder || 'desc').toUpperCase()
      ], ['createdAt', 'DESC']]
    };
    if (!query) return InventoryLoss.findAll(options);
    return InventoryLoss.findAndCountAll({
      ...options,
      where: searchWhere(query.search, ['itemName', 'inventoryType', 'reason', 'notes']),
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

  listPurchasesBetween(start, end) {
    return Purchase.findAll({
      where: { purchaseDate: { [Op.gte]: start, [Op.lt]: end } },
      include: [{ model: Vendor, attributes: ['name'] }, { model: PurchaseItem, as: 'items' }],
      order: [['purchaseDate', 'ASC']]
    });
  }

  listReportInventory() {
    return Promise.all([
      RawMaterial.findAll({ where: { active: true }, order: [['name', 'ASC']] }),
      Equipment.findAll({ where: { active: true }, order: [['name', 'ASC']] })
    ]);
  }

  async profitLoss(start, end) {
    const sales = await Sale.findAll({
      where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end } },
      include: [{ model: SaleItem, as: 'items' }]
    });
    const losses = await InventoryLoss.findAll({ where: { occurredAt: { [Op.gte]: start, [Op.lt]: end } } });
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
