import { Op, Transaction, col, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { MarketplaceImportedOrder, MarketplacePayoutImport, MarketplaceSyncJob, InventoryReservation, MarketplacePayoutRow, MarketplaceSkuMapping, Product } from '../config/models.js';
import { fromJsonText } from './model-rows.js';
/**
 * SQL of marketplace-operations-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class MarketplaceOperationsRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  prepareOrdersMarketplaceSkuMappings(params = {}, transaction = undefined) {
    return MarketplaceSkuMapping.findAll({
      attributes: ['externalSku', 'productId', [col('product.name'), 'name'], [col('product.sku'), 'sku']],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { channel: params.channel, storeKey: params.storeKey, active: true, externalSku: params.skus },
      raw: true,
      transaction
    });
  }
  prepareOrdersMarketplaceImportedOrders(params = {}, transaction = undefined) {
    return MarketplaceImportedOrder.findAll({ attributes: ['externalOrderId'], where: { channel: params.channel, storeKey: params.storeKey, externalOrderId: params.ids }, raw: true, transaction });
  }
  /** The active product with its live reserved quantity; resolves to `[[product]]` or `[[]]`. */
  async publishListing(params = {}, transaction = undefined) {
    const product = await Product.findOne({
      attributes: ['id', 'name', 'description', 'sku', 'stock', 'salePrice'],
      where: { id: params.productId, active: true }, raw: true, transaction
    });
    if (!product) return [[]];
    return [[{ ...product, reserved: await this.reservedQuantity(product.id, transaction) }]];
  }
  currency(params = {}, transaction = undefined) {
    return MarketplacePayoutImport.create({ id: params.id, channel: params.channel, storeKey: params.storeKey, sourceName: params.sourceName, rowCount: params.count, importedBy: params.actorId }, { transaction });
  }
  /** The imported order a payout row refers to; resolves to `[rows]`. */
  async statementMarketplaceImportedOrders(params = {}, transaction = undefined) {
    const rows = await MarketplaceImportedOrder.findAll({
      attributes: ['id', 'localSaleId', 'orderTotal'],
      where: { channel: params.channel, storeKey: params.storeKey, externalOrderId: params.orderId },
      raw: true, transaction
    });
    return [rows];
  }
  /**
   * Stores one payout row unless the same payout/order pair was already imported for the store.
   * Resolves to `[[{ id }]]` when inserted and `[[]]` when it existed (the insert runs in a savepoint).
   */
  async statementInsertMarketplacePayoutRows(params = {}, transaction = undefined) {
    const [row, created] = await MarketplacePayoutRow.findOrCreate({
      where: { channel: params.channel, storeKey: params.storeKey, providerPayoutId: params.payoutId, externalOrderId: params.orderId },
      defaults: {
        id: params.id, importId: params.importId, localSaleId: params.saleId, grossAmount: params.gross,
        commissionAmount: params.commission, shippingAmount: params.shipping, otherFeeAmount: params.other, netAmount: params.net,
        currency: params.currency, settledAt: params.settledAt, matchStatus: params.status, expectedAmount: params.expected,
        varianceAmount: params.variance, rawData: fromJsonText(params.raw)
      },
      transaction
    });
    return [created ? [{ id: row.id }] : []];
  }
  statementUpdateMarketplacePayoutImports(params = {}, transaction = undefined) {
    return MarketplacePayoutImport.update({ matchedCount: params.matched, varianceCount: params.variance, unmatchedCount: params.unmatched }, { where: { id: params.id }, transaction });
  }
  listPayoutRows(params = {}, transaction = undefined) {
    return MarketplacePayoutRow.findAll({
      attributes: ['id', 'channel', 'storeKey', ['provider_payout_id', 'payoutId'], 'externalOrderId', 'localSaleId',
        ['gross_amount', 'gross'], ['commission_amount', 'commission'], ['shipping_amount', 'shippingFee'], ['other_fee_amount', 'otherFee'],
        ['net_amount', 'net'], 'currency', 'settledAt', 'matchStatus', ['expected_amount', 'expected'], ['variance_amount', 'variance'], 'createdAt'],
      where: { ...(params.channel ? { channel: params.channel } : {}), ...(params.status ? { matchStatus: params.status } : {}) },
      order: [['createdAt', 'DESC']],
      limit: params.limit,
      raw: true,
      transaction
    });
  }
  listMappings(params = {}, transaction = undefined) {
    return MarketplaceSkuMapping.findAll({
      attributes: ['id', 'channel', 'storeKey', 'productId', [col('product.name'), 'productName'], [col('product.sku'), 'sku'],
        'externalSku', 'externalVariantId', 'priceMode', 'priceValue', 'commissionPercent', 'safetyStock', 'active', 'lastSyncedAt'],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { channel: params.channel, storeKey: params.storeKey },
      order: [[col('product.name'), 'ASC']],
      raw: true,
      transaction
    });
  }
  /** Creates or updates the mapping of (channel, storeKey, externalSku); resolves to `[[{ id }]]` with the stored id. */
  async saveMapping(params = {}, transaction = undefined) {
    const values = {
      productId: params.productId, externalVariantId: params.externalVariantId, priceMode: params.priceMode, priceValue: params.priceValue,
      commissionPercent: params.commissionPercent, safetyStock: params.safetyStock, active: params.active
    };
    await MarketplaceSkuMapping.bulkCreate([{ id: params.id, channel: params.channel, storeKey: params.storeKey, externalSku: params.externalSku, ...values }], {
      conflictAttributes: ['channel', 'storeKey', 'externalSku'],
      updateOnDuplicate: [...Object.keys(values), 'updatedAt'],
      transaction
    });
    const stored = await MarketplaceSkuMapping.findOne({
      attributes: ['id'], where: { channel: params.channel, storeKey: params.storeKey, externalSku: params.externalSku }, raw: true, transaction
    });
    return [[stored]];
  }
  /** The active mapping of a product with its stock and live reservations. */
  async calculateChannelStock(params = {}, transaction = undefined) {
    const rows = await MarketplaceSkuMapping.findAll({
      attributes: ['externalSku', 'externalVariantId', 'safetyStock', 'productId', [col('product.stock'), 'stock']],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { channel: params.channel, storeKey: params.storeKey, productId: params.productId, active: true },
      raw: true,
      transaction
    });
    return Promise.all(rows.map(async ({ productId, ...row }) => ({ ...row, reserved: await this.reservedQuantity(productId, transaction) })));
  }
  syncStock(params = {}, transaction = undefined) {
    return MarketplaceSkuMapping.update({ lastSyncedAt: fn('now') }, { where: { channel: params.channel, storeKey: params.storeKey, productId: params.productId }, silent: true, transaction });
  }
  calculateChannelPrice(params = {}, transaction = undefined) {
    return MarketplaceSkuMapping.findAll({
      attributes: ['externalSku', 'externalVariantId', 'priceMode', 'priceValue', 'commissionPercent', [col('product.sale_price'), 'basePrice']],
      include: [{ model: Product, as: 'product', attributes: [], required: true }],
      where: { channel: params.channel, storeKey: params.storeKey, productId: params.productId, active: true },
      raw: true,
      transaction
    });
  }
  syncPrice(params = {}, transaction = undefined) {
    return this.syncStock(params, transaction);
  }
  /** The earliest imported order with the same buyer phone hash and total (±0.01) within the given time window. */
  statementMarketplaceImportedOrders2(params = {}, transaction = undefined) {
    const total = Number(params.total);
    return MarketplaceImportedOrder.findAll({
      attributes: ['id'],
      where: {
        buyerPhoneHash: params.phoneHash,
        orderTotal: { [Op.gt]: total - 0.01, [Op.lt]: total + 0.01 },
        orderCreatedAt: { [Op.between]: [params.fromDate, params.toDate] }
      },
      order: [['importedAt', 'ASC']],
      limit: 1,
      raw: true,
      transaction
    });
  }
  /** Imports an order unless (channel, storeKey, externalOrderId) exists; resolves to `[created]`. */
  async statementInsertMarketplaceImportedOrders(params = {}, transaction = undefined) {
    const [, created] = await MarketplaceImportedOrder.findOrCreate({
      where: { channel: params.channel, storeKey: params.storeKey, externalOrderId: params.externalOrderId },
      defaults: {
        id: params.id, externalStatus: params.status, orderCreatedAt: params.createdAt, buyerPhoneHash: params.phoneHash,
        orderTotal: params.total, lines: fromJsonText(params.lines), rawPayload: fromJsonText(params.raw),
        suspectedDuplicateOf: params.suspectId, importSource: params.importSource
      },
      transaction
    });
    return [created];
  }
  /** Schedules (or re-arms) the sync job of a store; resolves to `[[job]]`. */
  async statementInsertMarketplaceSyncJobs(params = {}, transaction = undefined) {
    await MarketplaceSyncJob.bulkCreate([{ id: params.id, channel: params.channel, storeKey: params.storeKey, status: 'idle', nextRunAt: fn('now'), lastError: null }], {
      conflictAttributes: ['channel', 'storeKey'],
      updateOnDuplicate: ['status', 'nextRunAt', 'lastError', 'updatedAt'],
      transaction
    });
    const job = await MarketplaceSyncJob.findOne({
      attributes: ['id', 'channel', 'storeKey', 'status', 'nextRunAt', 'lastSuccessAt', 'lastError'],
      where: { channel: params.channel, storeKey: params.storeKey }, raw: true, transaction
    });
    return [[job]];
  }
  statementDeleteMarketplaceSyncJobs(params = {}, transaction = undefined) {
    return MarketplaceSyncJob.destroy({ where: { channel: params.channel, storeKey: params.storeKey }, transaction });
  }
  listSyncJobs(params = {}, transaction = undefined) {
    return MarketplaceSyncJob.findAll({ attributes: ['id', 'channel', 'storeKey', ['cursor_value', 'cursor'], 'status', 'nextRunAt', 'lastSuccessAt', 'lastError'], order: [['channel', 'ASC'], ['storeKey', 'ASC']], raw: true, transaction });
  }
  statementUpdateMarketplaceImportedOrders(params = {}, transaction = undefined) {
    return MarketplaceImportedOrder.update({ externalStatus: params.status }, {
      where: {
        channel: params.channel, storeKey: params.storeKey, externalOrderId: params.orderId,
        [Op.or]: [{ externalStatus: null }, { externalStatus: { [Op.ne]: params.status } }]
      },
      transaction
    });
  }
  statementUpdateMarketplaceSyncJobs(params = {}, transaction = undefined) {
    return MarketplaceSyncJob.update({
      cursorValue: params.cursor, status: 'idle', lastSuccessAt: fn('now'), lastError: null, nextRunAt: new Date(Date.now() + 5 * 60 * 1000)
    }, { where: { channel: params.channel, storeKey: params.storeKey }, transaction });
  }
  /** Marks jobs stuck in "running" for over 10 minutes (a crashed worker) as failed so they are picked up again. */
  runDueSyncJobsUpdateMarketplaceSyncJobs(params = {}, transaction = undefined) {
    return MarketplaceSyncJob.update({
      status: 'failed', nextRunAt: fn('now'), lastError: 'Recovered a sync job left running after worker interruption.'
    }, { where: { status: 'running', updatedAt: { [Op.lt]: new Date(Date.now() - 10 * 60 * 1000) } }, transaction });
  }
  /**
   * Claims up to 20 due jobs and marks them running. The rows are locked with SKIP LOCKED inside one transaction, so
   * concurrent workers claim disjoint jobs. Resolves to `[{ channel, storeKey, cursor }]`.
   */
  async runDueSyncJobsUpdateMarketplaceSyncJobs2() {
    return MarketplaceSyncJob.sequelize.transaction(async (transaction) => {
      const due = await MarketplaceSyncJob.findAll({
        attributes: ['id', 'channel', 'storeKey', ['cursor_value', 'cursor']],
        where: { status: { [Op.ne]: 'running' }, nextRunAt: { [Op.lte]: fn('now') } },
        order: [['nextRunAt', 'ASC']],
        limit: 20,
        lock: Transaction.LOCK.UPDATE,
        skipLocked: true,
        raw: true,
        transaction
      });
      if (!due.length) return [];
      await MarketplaceSyncJob.update({ status: 'running' }, { where: { id: due.map((job) => job.id) }, transaction });
      return due.map(({ id, ...job }) => job);
    });
  }
  statementUpdateMarketplaceSyncJobs2(params = {}, transaction = undefined) {
    return MarketplaceSyncJob.update({ status: 'failed', lastError: params.error, nextRunAt: new Date(Date.now() + 2 * 60 * 1000) }, {
      where: { channel: params.channel, storeKey: params.storeKey }, transaction
    });
  }
  listOrders(params = {}, transaction = undefined) {
    return MarketplaceImportedOrder.findAll({
      attributes: ['id', 'channel', 'storeKey', 'externalOrderId', ['external_status', 'status'], ['order_created_at', 'createdAt'],
        ['order_total', 'total'], 'lines', 'suspectedDuplicateOf', 'localSaleId', ['import_source', 'source'], 'importedAt'],
      where: { ...(params.channel ? { channel: params.channel } : {}), ...(params.storeKey ? { storeKey: params.storeKey } : {}) },
      order: [['importedAt', 'DESC']],
      limit: params.limit,
      raw: true,
      transaction
    });
  }
  /** Quantity of a product held by live reservations (reserved or in checkout, not expired). */
  async reservedQuantity(productId, transaction = undefined) {
    const row = await InventoryReservation.findOne({
      attributes: [[fn('COALESCE', fn('SUM', col('quantity')), 0), 'reserved']],
      where: {
        productId, status: ['reserved', 'checkout'],
        [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: fn('now') } }]
      },
      raw: true,
      transaction
    });
    return row?.reserved ?? '0';
  }
}
