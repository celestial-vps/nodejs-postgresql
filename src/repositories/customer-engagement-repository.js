import { Op, fn, col, literal } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Customer, Product, CustomerWishlistShare, CustomerStockSubscription, Sale, CustomerSaleSurvey, CustomerWishlist, ProductCompatibility, UserNotification } from '../config/models.js';
import { insertReturning, updateReturning, compareDecimals, fromJsonText, upsertReturning } from './model-rows.js';
/**
 * SQL of customer-engagement-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class CustomerEngagementRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  customerForUser(params = {}, transaction = undefined) {
    return Customer.findAll({ attributes: ['id'], where: { userId: params.userId, active: true }, raw: true, transaction });
  }
  activeProduct(params = {}, transaction = undefined) {
    return Product.findAll({ attributes: ['id', 'name', 'sku', 'salePrice', 'stock', 'category'], where: { id: params.productId, active: true }, raw: true, transaction });
  }
  /** The customer's wishlist (active products), newest first, with the price change since the product was saved. */
  async listWishlist(params = {}, transaction = undefined) {
    const rows = await CustomerWishlist.findAll({
      attributes: ['id', 'productId', [col('product.name'), 'name'], [col('product.sku'), 'sku'], 'savedPrice', [col('product.sale_price'), 'currentPrice'],
        [col('product.stock'), 'stock'], 'createdAt'],
      include: [{ model: Product, as: 'product', attributes: [], required: true, where: { active: true } }],
      where: { customerId: params.customerId }, order: [['createdAt', 'DESC'], ['id', 'ASC']], raw: true, transaction
    });
    const compare = (row) => (row.savedPrice == null || row.currentPrice == null ? null : compareDecimals(row.currentPrice, row.savedPrice));
    return rows.map(({ createdAt, ...row }) => {
      const change = compare(row);
      return { ...row, priceDropped: change == null ? null : change < 0, priceIncreased: change == null ? null : change > 0, createdAt };
    });
  }
  /** Adds the product to the wishlist at its current price; an existing entry is returned unchanged. */
  async addWishlist(params = {}, transaction = undefined) {
    const [row] = await CustomerWishlist.findOrCreate({
      where: { customerId: params.customerId, productId: params.productId },
      defaults: { id: params.id, savedPrice: params.price }, transaction
    });
    return [{ id: row.id, productId: row.productId, savedPrice: row.savedPrice, createdAt: row.createdAt }];
  }
  async removeWishlist(params = {}, transaction = undefined) {
    const rowCount = await CustomerWishlist.destroy({ where: { customerId: params.customerId, productId: params.productId }, transaction });
    return [[], { rowCount }];
  }
  async createWishlistShareCustomerWishlists(params = {}, transaction = undefined) {
    return [{ count: await CustomerWishlist.count({ where: { customerId: params.customerId }, transaction }) }];
  }
  createWishlistShareInsertCustomerWishlistShares(params = {}, transaction = undefined) {
    return insertReturning(CustomerWishlistShare, { id: params.id, customerId: params.customerId, tokenHash: params.tokenHash }, { transaction }, ['id', 'expiresAt']);
  }
  getSharedWishlistCustomerWishlistShares(params = {}, transaction = undefined) {
    return CustomerWishlistShare.findAll({ attributes: ['id', 'expiresAt'], where: { tokenHash: params.tokenHash, revokedAt: null, expiresAt: { [Op.gt]: fn('now') } }, raw: true, transaction });
  }
  /** Active products in the wishlist of the share's customer, newest first. */
  async getSharedWishlistCustomerWishlistShares2(params = {}, transaction = undefined) {
    const share = await CustomerWishlistShare.findOne({ attributes: ['customerId'], where: { id: params.id }, raw: true, transaction });
    if (!share) return [];
    return CustomerWishlist.findAll({
      attributes: [[col('product.id'), 'productId'], [col('product.name'), 'name'], [col('product.sku'), 'sku'],
        [col('product.sale_price'), 'currentPrice'], [col('product.stock'), 'stock']],
      include: [{ model: Product, as: 'product', attributes: [], required: true, where: { active: true } }],
      where: { customerId: share.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  revokeWishlistShare(params = {}, transaction = undefined) {
    return updateReturning(CustomerWishlistShare, { revokedAt: fn('now') }, { where: { id: params.id, customerId: params.customerId, revokedAt: null }, transaction }, ['id']);
  }
  /** Subscribes to a back-in-stock notice; an existing subscription is re-activated and restarted. */
  subscribeToStock(params = {}, transaction = undefined) {
    return upsertReturning(CustomerStockSubscription, {
      id: params.id, customerId: params.customerId, productId: params.productId, active: true, notifiedAt: null, createdAt: new Date()
    }, ['customerId', 'productId'], ['active', 'notifiedAt', 'createdAt'], { transaction }, ['id', 'productId', 'active', 'createdAt']);
  }
  listStockSubscriptions(params = {}, transaction = undefined) {
    return CustomerStockSubscription.findAll({
      attributes: ['id', 'productId', [col('product.name'), 'name'], [col('product.sku'), 'sku'], [col('product.stock'), 'stock'], 'notifiedAt', 'createdAt'],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { customerId: params.customerId, active: true }, order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  /** Back-in-stock notification for the user (`ON CONFLICT DO NOTHING` on the id). */
  async statementInsertUserNotifications(params = {}, transaction = undefined) {
    await UserNotification.bulkCreate([{
      id: params.id, userId: params.userId, category: 'stock', title: 'Produk tersedia kembali', body: params.body, data: fromJsonText(params.data)
    }], { ignoreDuplicates: true, transaction });
    return [[], { rowCount: 1 }];
  }
  statementUpdateCustomerStockSubscriptions(params = {}, transaction = undefined) {
    return CustomerStockSubscription.update({ notifiedAt: fn('now') }, { where: { id: params.id, notifiedAt: null }, transaction });
  }
  statementUpdateCustomerStockSubscriptions2(params = {}, transaction = undefined) {
    return CustomerStockSubscription.update({ notifiedAt: null }, { where: { id: params.id }, transaction });
  }
  async cancelStockSubscription(params = {}, transaction = undefined) {
    const [rowCount] = await CustomerStockSubscription.update({ active: false }, {
      where: { customerId: params.customerId, productId: params.productId, active: true }, transaction
    });
    return [[], { rowCount }];
  }
  /** Active products compatible with the product (recorded on either side), in stock first, then by name (max 12). */
  async recommendations(params = {}, transaction = undefined) {
    const pairs = await ProductCompatibility.findAll({
      attributes: ['productId', 'compatibleProductId', 'note'],
      where: { [Op.or]: [{ productId: params.productId }, { compatibleProductId: params.productId }] }, raw: true, transaction
    });
    if (!pairs.length) return [];
    const otherOf = (pair) => (pair.productId === params.productId ? pair.compatibleProductId : pair.productId);
    const products = await Product.findAll({
      attributes: ['id', 'name', 'sku', 'category', 'salePrice', 'stock'],
      where: { id: { [Op.in]: [...new Set(pairs.map(otherOf))] }, active: true },
      order: [[literal('"stock" > 0'), 'DESC'], ['name', 'ASC'], ['id', 'ASC']], raw: true, transaction
    });
    return products.flatMap((product) => pairs.filter((pair) => otherOf(pair) === product.id).map((pair) => ({ ...product, note: pair.note }))).slice(0, 12);
  }
  /** The customer's last 100 finished sales with their survey answer, if any. */
  listMySurveys(params = {}, transaction = undefined) {
    return Sale.findAll({
      attributes: [['id', 'saleId'], ['created_at', 'saleDate'], 'total', [col('survey.rating'), 'rating'], [col('survey.reason'), 'reason'],
        [col('survey.created_at'), 'submittedAt']],
      include: [{ model: CustomerSaleSurvey, as: 'survey', attributes: [], required: false }],
      where: { customerId: params.customerId, status: 'done' }, order: [['createdAt', 'DESC']], limit: 100, subQuery: false, raw: true, transaction
    });
  }
  submitSurveySales(params = {}, transaction = undefined) {
    return Sale.findAll({ attributes: ['id'], where: { id: params.saleId, customerId: params.customerId, status: 'done' }, raw: true, transaction });
  }
  submitSurveyCustomerSaleSurveys(params = {}, transaction = undefined) {
    return CustomerSaleSurvey.findAll({ attributes: ['id'], where: { saleId: params.saleId }, raw: true, transaction });
  }
  submitSurveyInsertCustomerSaleSurveys(params = {}, transaction = undefined) {
    return insertReturning(CustomerSaleSurvey, { id: params.id, customerId: params.customerId, saleId: params.saleId, rating: params.rating, reason: params.reason }, { transaction }, ['id', 'saleId', 'rating', 'reason', 'createdAt']);
  }
}
