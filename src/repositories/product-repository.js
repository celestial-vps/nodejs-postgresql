import { Op, literal } from 'sequelize';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Product, ProductBarcodeAlias, ProductCategory, Vendor } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const fuzzySearchMaxEstimatedRows = 100000;
/**
 * SQL condition on products aliased `p` for the productType filter. Built from constants, never from input:
 * product = not a variant, variant = is a variant, sellable = has no variants of its own.
 */
const PRODUCT_TYPE_SQL = {
  product: 'NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id=p.id)',
  variant: 'EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id=p.id)',
  sellable: 'NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id=p.id)'
};
const productTypeSql = (productType) => PRODUCT_TYPE_SQL[productType] ?? 'true';

export class ProductRepository {
  findById(id, transaction) {
    return Product.findByPk(id, {
      ...(transaction ? { transaction } : {}),
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] },
        { model: Product, as: 'parentProduct', attributes: ['id', 'name', 'sku'] }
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

  /**
   * Active product whose SKU (case-insensitive), primary barcode, or active barcode alias equals `code` exactly.
   * Barcode matches win over SKU matches. Returns `{ id, sellable }` or null; `sellable` is false for a parent
   * product that has variants.
   */
  async findActiveIdByCode(code) {
    const [row] = await sequelize.query(`SELECT p.id,
        NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id) AS sellable
      FROM products p
      WHERE p.active = true AND (
        p.barcode = :code
        OR EXISTS (SELECT 1 FROM product_barcode_aliases a WHERE a.product_id = p.id AND a.active = true AND a.barcode = :code)
        OR LOWER(p.sku) = LOWER(:code)
      )
      ORDER BY (LOWER(p.sku) = LOWER(:code)) ASC
      LIMIT 1`, { replacements: { code }, type: QueryTypes.SELECT });
    return row ?? null;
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

  async findPage({ page, limit, search, activeOnly, productType, cursorMode = false, cursor, sortBy = 'name', sortOrder = 'asc' }) {
    if (cursorMode) return this.findCursorPage({ limit, search, activeOnly, productType, cursor });
    const where = {};
    let aliasProductIds = [];
    if (activeOnly) where.active = true;
    if (productType === 'product') where[Op.and] = [literal('NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id = "Product".id)')];
    if (productType === 'variant') where[Op.and] = [literal('EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id = "Product".id)')];
    if (productType === 'sellable') where[Op.and] = [literal('NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = "Product".id)')];
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      const aliases = await ProductBarcodeAlias.findAll({
        where: { active: true, barcode: { [Op.iLike]: `%${escaped}%` } },
        attributes: ['productId'],
        raw: true
      });
      aliasProductIds = [...new Set(aliases.map((row) => row.productId))];
      where[Op.or] = [
        { name: { [Op.iLike]: `%${escaped}%` } },
        { sku: { [Op.iLike]: `%${escaped}%` } },
        { barcode: { [Op.iLike]: `%${escaped}%` } },
        { category: { [Op.iLike]: `%${escaped}%` } },
        ...(aliasProductIds.length ? [{ id: { [Op.in]: aliasProductIds } }] : [])
      ];
    }
    const isLargeCatalog = search?.trim().length >= 3
      ? await this.isLargeCatalog()
      : false;
    if (isLargeCatalog && search) {
      const matchCount = await this.countProductMatches(search, activeOnly, productType);
      if (matchCount === 0 && !aliasProductIds.length) return { count: 0, rows: [] };
    }
    const result = await Product.findAndCountAll({
      where,
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] },
        { model: Product, as: 'parentProduct', attributes: ['id', 'name', 'sku'] }
      ],
      order: [[sortBy, sortOrder.toUpperCase()]],
      distinct: true,
      limit,
      offset: (page - 1) * limit
    });
    if (!search || result.count > 0 || search.trim().length < 3) return result;
    if (isLargeCatalog) return { count: 0, rows: [] };

    const fuzzyRows = await sequelize.query(`SELECT p.id,COUNT(*) OVER()::integer AS total
      FROM products p WHERE ${activeOnly ? 'p.active=true' : 'true'}
        AND ${productTypeSql(productType)} AND (
        p.name % :search OR p.sku % :search OR COALESCE(p.category,'') % :search OR COALESCE(p.barcode,'') % :search
        OR EXISTS (SELECT 1 FROM product_barcode_aliases a WHERE a.product_id=p.id AND a.active=true AND a.barcode % :search)
      ) ORDER BY GREATEST(similarity(p.name,:search),similarity(p.sku,:search),
        similarity(COALESCE(p.category,''),:search),similarity(COALESCE(p.barcode,''),:search)) DESC,p.name
      LIMIT :limit OFFSET :offset`, {
      replacements: { search: search.trim(), limit, offset: (page - 1) * limit },
      type: QueryTypes.SELECT
    });
    if (!fuzzyRows.length) return { count: 0, rows: [] };
    const ids = fuzzyRows.map((row) => row.id);
    const products = await Product.findAll({
      where: { id: { [Op.in]: ids } },
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] },
        { model: Product, as: 'parentProduct', attributes: ['id', 'name', 'sku'] }
      ]
    });
    const byId = new Map(products.map((product) => [product.id, product]));
    return { count: Number(fuzzyRows[0].total), rows: ids.map((id) => byId.get(id)).filter(Boolean) };
  }

  async isLargeCatalog() {
    const [catalogStats] = await sequelize.query(
      'SELECT reltuples::bigint AS estimated_rows FROM pg_class WHERE oid = to_regclass(:tableName)',
      { replacements: { tableName: 'products' }, type: QueryTypes.SELECT }
    );
    return Number(catalogStats?.estimated_rows ?? 0) > fuzzySearchMaxEstimatedRows;
  }

  async countProductMatches(search, activeOnly, productType) {
    const activeFilter = activeOnly ? 'p.active=true AND' : '';
    const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const [result] = await sequelize.query(`SELECT COUNT(*)::integer AS count FROM products p
      WHERE ${activeFilter} ${productTypeSql(productType)} AND (
        p.name ILIKE :pattern OR p.sku ILIKE :pattern OR p.barcode ILIKE :pattern OR p.category ILIKE :pattern
      )`, {
      replacements: { pattern },
      type: QueryTypes.SELECT
    });
    return Number(result?.count ?? 0);
  }

  async findCursorPage({ limit, search, activeOnly, productType, cursor }) {
    let cursorState = null;
    if (cursor) {
      try {
        cursorState = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      } catch {
        throw new AppError(400, 'INVALID_PRODUCT_CURSOR', 'Cursor katalog produk tidak valid');
      }
      if (typeof cursorState?.name !== 'string' || typeof cursorState?.id !== 'string' || !/^[\da-f-]{36}$/i.test(cursorState.id)) {
        throw new AppError(400, 'INVALID_PRODUCT_CURSOR', 'Cursor katalog produk tidak valid');
      }
    }
    const where = {};
    let aliasProductIds = [];
    if (activeOnly) where.active = true;
    if (productType === 'product') where[Op.and] = [literal('NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id = "Product".id)')];
    if (productType === 'variant') where[Op.and] = [literal('EXISTS (SELECT 1 FROM product_variants pv WHERE pv.variant_product_id = "Product".id)')];
    if (productType === 'sellable') where[Op.and] = [literal('NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = "Product".id)')];
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      const aliases = await ProductBarcodeAlias.findAll({
        where: { active: true, barcode: { [Op.iLike]: `%${escaped}%` } },
        attributes: ['productId'],
        raw: true
      });
      aliasProductIds = [...new Set(aliases.map((row) => row.productId))];
      where[Op.or] = [
        { name: { [Op.iLike]: `%${escaped}%` } },
        { sku: { [Op.iLike]: `%${escaped}%` } },
        { barcode: { [Op.iLike]: `%${escaped}%` } },
        { category: { [Op.iLike]: `%${escaped}%` } },
        ...(aliasProductIds.length ? [{ id: { [Op.in]: aliasProductIds } }] : [])
      ];
    }
    if (cursorState) {
      where[Op.and] = [
        ...(where[Op.and] ?? []),
        ...(where[Op.or] ? [{ [Op.or]: where[Op.or] }] : []),
        { [Op.or]: [{ name: { [Op.gt]: cursorState.name } }, { [Op.and]: [{ name: cursorState.name }, { id: { [Op.gt]: cursorState.id } }] }] }
      ];
      delete where[Op.or];
    }
    if (search) {
      const isLargeCatalog = await this.isLargeCatalog();
      if (isLargeCatalog) {
        const matchCount = await this.countProductMatches(search, activeOnly, productType);
        if (matchCount === 0 && !aliasProductIds.length) return { rows: [], hasMore: false, nextCursor: null };
      }
    }
    const rows = await Product.findAll({
      where,
      include: [
        { model: ProductCategory, as: 'productCategory', attributes: ['name'] },
        { model: Vendor, attributes: ['name'] },
        { model: Product, as: 'parentProduct', attributes: ['id', 'name', 'sku'] }
      ],
      order: [['name', 'ASC'], ['id', 'ASC']],
      limit: limit + 1
    });
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const finalRow = rows.at(-1);
    const nextCursor = hasMore && finalRow
      ? Buffer.from(JSON.stringify({ name: finalRow.name, id: finalRow.id })).toString('base64url')
      : null;
    return { rows, hasMore, nextCursor };
  }

  async create(values, transaction) {
    const product = await Product.create(values, transaction ? { transaction } : undefined);
    return transaction ? this.findById(product.id, transaction) : product;
  }

  async update(id, values, transaction) {
    const [count] = await Product.update(values, { where: { id }, ...(transaction ? { transaction } : {}) });
    return count ? this.findById(id, transaction) : null;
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
