import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Customer, EmailOutbox, OutboxEvent, Sale, SaleItem } from '../config/models.js';
import { getCorrelationId } from '../utils/request-context.js';

/** Records the current request's correlation id; the outbox publisher moves it to a Kafka header. */
const withCorrelation = (payload) => {
  const correlationId = getCorrelationId();
  return correlationId ? { ...payload, correlationId } : payload;
};

export class SaleRepository {
  findById(id, transaction, lock = false) {
    return Sale.findByPk(id, {
      include: [{ model: SaleItem, as: 'items' }, { model: Customer, as: 'customer' }],
      transaction,
      ...(lock && transaction ? { lock: { level: transaction.LOCK.UPDATE, of: Sale } } : {})
    });
  }

  findByIdempotencyKey(key) {
    return Sale.findOne({
      where: { idempotencyKey: key },
      include: [{ model: SaleItem, as: 'items' }]
    });
  }

  async findMine(userId, query) {
    const result = await Sale.findAndCountAll({
      where: {
        userId,
        ...(query.status ? { status: query.status } : {})
      },
      include: [{ model: SaleItem, as: 'items' }],
      order: [['createdAt', 'DESC']],
      limit: query.limit,
      offset: (query.page - 1) * query.limit,
      distinct: true
    });
    const count = Array.isArray(result.count) ? result.count.length : result.count;
    return {
      data: result.rows,
      pagination: {
        page: query.page,
        limit: query.limit,
        total: count,
        totalPages: Math.ceil(count / query.limit)
      }
    };
  }

  async searchTransactions({ query, limit, branchIds = null }) {
    const digits = query.replace(/\D/g, '');
    const ids = await sequelize.query(
      `SELECT DISTINCT s.id, s.created_at
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN sale_items si ON si.sale_id = s.id
       LEFT JOIN products p ON p.id = si.product_id
       LEFT JOIN product_barcode_aliases pba ON pba.product_id = p.id AND pba.active = true
       LEFT JOIN inventory_warehouses w ON w.id = s.warehouse_id
       WHERE (:branchScopeDisabled OR w.branch_id = ANY(ARRAY[:branchIds]::uuid[]))
         AND (
           s.id::text ILIKE '%' || :query || '%'
           OR (:phoneDigits <> '' AND regexp_replace(COALESCE(s.customer_phone, c.phone, ''), '[^0-9]', '', 'g') LIKE '%' || :phoneDigits || '%')
           OR si.sku = :query OR p.barcode = :query OR pba.barcode = :query
         )
       ORDER BY s.created_at DESC
       LIMIT :limit`,
      {
        replacements: {
          query,
          phoneDigits: digits,
          limit,
          branchScopeDisabled: !Array.isArray(branchIds),
          branchIds: Array.isArray(branchIds) ? branchIds : []
        },
        type: QueryTypes.SELECT
      }
    );
    if (!ids.length) return [];
    const found = await Sale.findAll({
      where: { id: { [Op.in]: ids.map((row) => row.id) } },
      include: [{ model: SaleItem, as: 'items' }]
    });
    const byId = new Map(found.map((sale) => [sale.id, sale]));
    return ids.map((row) => byId.get(row.id)).filter(Boolean);
  }

  async createWithOutbox({ sale, items, event }, transaction) {
    const created = await Sale.create(sale, { transaction });
    await SaleItem.bulkCreate(items.map((item) => ({ ...item, saleId: created.id })), { transaction });
    await OutboxEvent.create({
      aggregateId: created.id,
      eventType: 'payment.requested',
      payload: withCorrelation({ ...event, saleId: created.id })
    }, { transaction });
    return this.findById(created.id, transaction);
  }

  /** Queues an integration event in the caller's transaction (transactional outbox). */
  createOutboxEvent({ aggregateId, eventType, payload }, transaction) {
    return OutboxEvent.create({ aggregateId, eventType, payload: withCorrelation(payload) }, { transaction });
  }

  createReceiptOutbox({ saleId, recipient, payload }, transaction) {
    return EmailOutbox.create({ saleId, recipient, payload }, { transaction });
  }

  createOutboxTransaction() {
    return sequelize.transaction();
  }

  async claimOutboxEvents(limit = 10, leaseSeconds = 30) {
    return sequelize.transaction(async (transaction) => {
      const events = await OutboxEvent.findAll({
        where: { publishedAt: null, deadAt: null, nextAttemptAt: { [Op.lte]: new Date() } },
        order: [['createdAt', 'ASC']],
        limit,
        transaction,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true
      });
      const leaseUntil = new Date(Date.now() + leaseSeconds * 1000);
      for (const event of events) {
        await event.update({
          attempts: event.attempts + 1,
          nextAttemptAt: leaseUntil
        }, { transaction });
      }
      return events;
    });
  }

  markOutboxPublished(id) {
    return OutboxEvent.update({ publishedAt: new Date() }, { where: { id, publishedAt: null } });
  }

  rescheduleOutbox(id, attempts, error = null) {
    const delay = Math.min(60 * 60, 2 ** Math.min(attempts, 12));
    return OutboxEvent.update({
      nextAttemptAt: new Date(Date.now() + delay * 1000),
      lastError: error ? String(error.message ?? error).slice(0, 1000) : null
    }, { where: { id, publishedAt: null } });
  }

  /** Stops retrying an event; it stays in the table (dead_at set) for inspection and manual replay. */
  markOutboxDead(id, error) {
    return OutboxEvent.update({
      deadAt: new Date(),
      lastError: String(error?.message ?? error).slice(0, 1000)
    }, { where: { id, publishedAt: null, deadAt: null } });
  }

  getReport({ start, end, topLimit, branchIds = null }) {
    const include = Array.isArray(branchIds)
      ? [{ association: 'warehouse', attributes: [], required: true, where: { branchId: { [Op.in]: branchIds } } }]
      : [];
    return Promise.all([
      Sale.findOne({
        attributes: [
          [sequelize.fn('COALESCE', sequelize.fn('SUM', sequelize.col('total')), '0.00'), 'revenue'],
          [sequelize.fn('COUNT', sequelize.col('Sale.id')), 'transactionCount']
        ],
        where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end } },
        include,
        raw: true
      }),
      // Top products of the period by units, then revenue.
      SaleItem.findAll({
        attributes: ['productName', 'sku', [sequelize.cast(sequelize.fn('SUM', sequelize.col('SaleItem.quantity')), 'integer'), 'quantity'],
          [sequelize.cast(sequelize.fn('SUM', sequelize.col('SaleItem.line_total')), 'numeric(10,2)'), 'revenue']],
        include: [{ model: Sale, attributes: [], required: true, where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end } }, include }],
        group: [sequelize.col('SaleItem.product_name'), sequelize.col('SaleItem.sku')],
        order: [[sequelize.fn('SUM', sequelize.col('SaleItem.quantity')), 'DESC'], [sequelize.fn('SUM', sequelize.col('SaleItem.line_total')), 'DESC']],
        limit: topLimit, subQuery: false, raw: true
      })
    ]);
  }
}
