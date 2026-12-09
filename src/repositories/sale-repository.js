import { Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Customer, EmailOutbox, OutboxEvent, Sale, SaleItem } from '../config/models.js';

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

  async createWithOutbox({ sale, items, event }, transaction) {
    const created = await Sale.create(sale, { transaction });
    await SaleItem.bulkCreate(items.map((item) => ({ ...item, saleId: created.id })), { transaction });
    await OutboxEvent.create({
      aggregateId: created.id,
      eventType: 'payment.requested',
      payload: { ...event, saleId: created.id }
    }, { transaction });
    return this.findById(created.id, transaction);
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
        where: { publishedAt: null, nextAttemptAt: { [Op.lte]: new Date() } },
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

  rescheduleOutbox(id, attempts) {
    const delay = Math.min(60 * 60, 2 ** Math.min(attempts, 12));
    return OutboxEvent.update({
      nextAttemptAt: new Date(Date.now() + delay * 1000)
    }, { where: { id, publishedAt: null } });
  }

  getReport({ start, end, topLimit, branchIds = null }) {
    const branchFilter = Array.isArray(branchIds)
      ? { '$warehouse.branchId$': { [Op.in]: branchIds } }
      : {};
    return Promise.all([
      Sale.findOne({
        attributes: [
          [sequelize.fn('COALESCE', sequelize.fn('SUM', sequelize.col('total')), '0.00'), 'revenue'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'transactionCount']
        ],
        where: { status: 'done', createdAt: { [Op.gte]: start, [Op.lt]: end }, ...branchFilter },
        include: Array.isArray(branchIds)
          ? [{ association: 'warehouse', attributes: [], required: true }]
          : [],
        raw: true
      }),
      sequelize.query(
        `SELECT si.product_name AS "productName", si.sku, SUM(si.quantity)::integer AS quantity,
                SUM(si.line_total)::numeric(10,2) AS revenue
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
           AND (:branchScopeDisabled OR EXISTS (
             SELECT 1 FROM inventory_warehouses w
             WHERE w.id = s.warehouse_id AND w.branch_id = ANY(CAST(:branchIds AS uuid[]))
           ))
         GROUP BY si.product_name, si.sku
         ORDER BY SUM(si.quantity) DESC, SUM(si.line_total) DESC
         LIMIT :topLimit`,
        {
          replacements: {
            start,
            end,
            topLimit,
            branchScopeDisabled: !Array.isArray(branchIds),
            branchIds: Array.isArray(branchIds) ? branchIds : []
          },
          type: QueryTypes.SELECT
        }
      )
    ]);
  }
}
