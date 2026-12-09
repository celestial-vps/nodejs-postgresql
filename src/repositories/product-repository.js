import { Op, literal } from 'sequelize';
import { Product, ProductBarcodeAlias, ProductCategory, Vendor } from '../config/models.js';

export class ProductRepository {
  findById(id, transaction) {
    return Product.findByPk(id, {
      ...(transaction ? { transaction } : {}),
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] }
      ]
    });
  }

  findByIds(ids, transaction) {
    return Product.findAll({
      where: { id: { [Op.in]: ids } },
      order: [['id', 'ASC']],
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }

  findBySkus(skus) {
    return Product.findAll({
      where: { sku: { [Op.in]: skus } },
      attributes: ['id', 'sku'],
      order: [['sku', 'ASC']]
    });
  }

  findByPrimaryBarcode(barcode) {
    return Product.findOne({ where: { barcode }, attributes: ['id', 'barcode'] });
  }

  hasVariants(parentProductId) {
    return Product.count({ where: { parentProductId } }).then((count) => count > 0);
  }

  findActiveCategory(id) {
    return ProductCategory.findOne({ where: { id, active: true }, attributes: ['id', 'name'] });
  }

  findActiveVendor(id) {
    return Vendor.findOne({ where: { id, active: true }, attributes: ['id', 'name'] });
  }

  async findPage({ page, limit, search, activeOnly, sortBy = 'name', sortOrder = 'asc' }) {
    const where = {};
    if (activeOnly) where.active = true;
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      const aliases = await ProductBarcodeAlias.findAll({
        where: { active: true, barcode: { [Op.iLike]: `%${escaped}%` } },
        attributes: ['productId'],
        raw: true
      });
      where[Op.or] = [
        { name: { [Op.iLike]: `%${escaped}%` } },
        { sku: { [Op.iLike]: `%${escaped}%` } },
        { barcode: { [Op.iLike]: `%${escaped}%` } },
        { category: { [Op.iLike]: `%${escaped}%` } },
        ...(aliases.length ? [{ id: { [Op.in]: [...new Set(aliases.map((row) => row.productId))] } }] : [])
      ];
    }
    return Product.findAndCountAll({
      where,
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] }
      ],
      order: [[sortBy, sortOrder.toUpperCase()]],
      distinct: true,
      limit,
      offset: (page - 1) * limit
    });
  }

  async create(values, transaction) {
    const product = await Product.create(values, transaction ? { transaction } : undefined);
    return transaction ? this.findById(product.id, transaction) : product;
  }

  async update(id, values) {
    const [count] = await Product.update(values, { where: { id } });
    return count ? this.findById(id) : null;
  }

  async changeStock(id, adjustment) {
    const where = { id };
    if (adjustment < 0) where.stock = { [Op.gte]: Math.abs(adjustment) };
    const [count] = await Product.update(
      { stock: literal(`"stock" + (${Number(adjustment)})`) },
      { where }
    );
    return count ? this.findById(id) : null;
  }

  async reserveStock(id, quantity, transaction) {
    const [count] = await Product.update(
      { stock: literal(`"stock" - ${Number(quantity)}`) },
      { where: { id, active: true, stock: { [Op.gte]: quantity } }, transaction }
    );
    return count === 1;
  }

  restoreStock(id, quantity, transaction) {
    return Product.update(
      { stock: literal(`"stock" + ${Number(quantity)}`) },
      { where: { id }, transaction }
    );
  }
}
