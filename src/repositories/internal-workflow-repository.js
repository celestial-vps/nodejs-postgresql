import { fn, literal, Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer, CustomerServiceCase, CustomerServiceCaseEvent, InternalAnnouncement, InternalAnnouncementRead, Product,
  ProductChangeHistory, ProductPriceChangeRequest, ProductReplacement, User, UserSavedView, UserUiPreference
} from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Constant ranking used to sort the service queue: urgent first, unknown values last. */
const PRIORITY_RANK = literal("CASE \"CustomerServiceCase\".\"priority\" WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END");
/** A user sees a service case when they are an admin, its assignee or its creator. */
const caseAccess = ({ actorId, isAdmin }) => (isAdmin ? {} : { [Op.or]: [{ assignedTo: actorId }, { createdBy: actorId }] });
/**
 * Data access for internal workflows: product price approvals and replacements, announcements,
 * service cases, saved views and UI preferences. The vendor scorecard stays as SQL because it
 * combines filtered aggregates over purchase orders, receipts and quality inspections.
 */
export class InternalWorkflowRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }

  async listProductHistory(productId) {
    const rows = await ProductChangeHistory.findAll({ where: { productId }, order: [['changedAt', 'DESC']], limit: 200 });
    return rows.map(plain);
  }
  findActiveProduct(id) {
    return Product.findOne({ where: { id, active: true }, attributes: ['id', 'salePrice'] }).then(plain);
  }
  countProducts(ids) {
    return Product.count({ where: { id: ids } });
  }
  async createPriceRequest(values) {
    return plain(await ProductPriceChangeRequest.create(values));
  }
  async listPriceRequests({ status, limit }) {
    const rows = await ProductPriceChangeRequest.findAll({
      where: status ? { status } : {},
      include: [
        { model: Product, as: 'product', attributes: ['name', 'sku'], required: true },
        { model: User, as: 'requester', attributes: ['name'], required: true }
      ],
      order: [['createdAt', 'DESC']],
      limit
    });
    return rows.map(plain);
  }
  findPriceRequestForUpdate(id, transaction) {
    return ProductPriceChangeRequest.findByPk(id, { lock: transaction.LOCK.UPDATE, transaction }).then(plain);
  }
  /**
   * Applies the price only while the product still has the price the request was based on.
   * The actor is passed to the history trigger through the transaction-local app.actor_id setting.
   */
  async applyProductPrice({ productId, previousPrice, newPrice, actorId }, transaction) {
    await sequelize.query("SELECT set_config('app.actor_id', :actor, true)", { replacements: { actor: actorId ?? '' }, transaction });
    const [count] = await Product.update({ salePrice: newPrice }, { where: { id: productId, salePrice: previousPrice }, transaction });
    return count > 0;
  }
  async decidePriceRequest(id, { status, decidedBy, decisionNote }, transaction) {
    const [, rows] = await ProductPriceChangeRequest.update(
      { status, decidedBy, decisionNote, decidedAt: fn('now') },
      { where: { id }, returning: true, transaction }
    );
    return plain(rows[0]);
  }
  /** Inserts or replaces the replacement of a product; the creation time is reset on replace like before. */
  async upsertReplacement({ productId, replacementProductId, reason, createdBy }) {
    const [row] = await ProductReplacement.upsert({ productId, replacementProductId, reason, createdBy, createdAt: new Date() });
    return plain(row);
  }
  findReplacement(productId) {
    return ProductReplacement.findByPk(productId, {
      include: [{ model: Product, as: 'replacement', attributes: ['name', 'sku'], required: true }]
    }).then(plain);
  }
  deleteReplacement(productId) {
    return ProductReplacement.destroy({ where: { productId } });
  }

  /** Active announcements for a role, limited to global ones and the given branches unless all branches are visible. */
  async listActiveAnnouncements({ userId, role, allBranches, branchIds }) {
    const now = fn('now');
    const rows = await InternalAnnouncement.findAll({
      where: {
        startsAt: { [Op.lte]: now },
        [Op.and]: [
          { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: now } }] },
          ...(allBranches ? [] : [{ [Op.or]: [{ branchId: null }, { branchId: { [Op.in]: branchIds } }] }])
        ],
        audienceRoles: { [Op.contains]: [role] }
      },
      include: [{ model: InternalAnnouncementRead, as: 'reads', where: { userId }, required: false, attributes: ['userId'] }],
      order: [['startsAt', 'DESC']],
      limit: 100,
      subQuery: false
    });
    return rows.map(plain);
  }
  async createAnnouncement(values) {
    return plain(await InternalAnnouncement.create(values));
  }
  /** Idempotent; unknown announcements are ignored. */
  async markAnnouncementRead(announcementId, userId) {
    if (!await InternalAnnouncement.count({ where: { id: announcementId } })) return;
    await InternalAnnouncementRead.bulkCreate([{ announcementId, userId }], { ignoreDuplicates: true });
  }

  async listServiceCases({ status, priority, limit, actorId, isAdmin }) {
    const rows = await CustomerServiceCase.findAll({
      where: { ...(status ? { status } : {}), ...(priority ? { priority } : {}), ...caseAccess({ actorId, isAdmin }) },
      include: [
        { model: Customer, as: 'customer', attributes: ['name'] },
        { model: User, as: 'assignee', attributes: ['name'] }
      ],
      order: [[PRIORITY_RANK, 'ASC'], ['dueAt', 'ASC NULLS LAST'], ['createdAt', 'DESC']],
      limit
    });
    return rows.map(plain);
  }
  async createServiceCase(values, event) {
    return this.transaction(async (transaction) => {
      const created = await CustomerServiceCase.create(values, { transaction });
      await CustomerServiceCaseEvent.create({ ...event, caseId: created.id }, { transaction });
      return plain(created);
    });
  }
  /** Updates a case the actor may see and records the event. Returns null when the case is not visible. */
  async updateServiceCase(id, changes, access, eventFor) {
    return this.transaction(async (transaction) => {
      const [, rows] = await CustomerServiceCase.update(changes, {
        where: { id, ...caseAccess(access) }, returning: true, transaction
      });
      if (!rows.length) return null;
      const updated = plain(rows[0]);
      await CustomerServiceCaseEvent.create({ caseId: id, ...eventFor(updated) }, { transaction });
      return updated;
    });
  }
  /** Events of a visible case, oldest first; an empty list when the case is not visible. */
  async listServiceCaseEvents(caseId, access) {
    const visible = await CustomerServiceCase.count({ where: { id: caseId, ...caseAccess(access) } });
    if (!visible) return [];
    const rows = await CustomerServiceCaseEvent.findAll({ where: { caseId }, order: [['createdAt', 'ASC'], ['id', 'ASC']] });
    return rows.map(plain);
  }

  async listSavedViews(userId) {
    const rows = await UserSavedView.findAll({ where: { userId }, order: [['resource', 'ASC'], ['name', 'ASC']] });
    return rows.map(plain);
  }
  /** Upserts by (user, resource, name). Making a view the default first clears the previous default. */
  saveView({ userId, resource, name, configuration, isDefault }) {
    return this.transaction(async (transaction) => {
      if (isDefault) await UserSavedView.update({ isDefault: false }, { where: { userId, resource, isDefault: true }, transaction });
      const [row] = await UserSavedView.upsert(
        { userId, resource, name, configuration, isDefault },
        { conflictFields: ['user_id', 'resource', 'name'], transaction }
      );
      return plain(row);
    });
  }
  deleteSavedView(id, userId) {
    return UserSavedView.destroy({ where: { id, userId } });
  }
  findPreference(userId, key) {
    return UserUiPreference.findOne({ where: { userId, key } }).then(plain);
  }
  async savePreference(userId, key, value) {
    await UserUiPreference.upsert({ userId, key, value });
  }

  vendorScorecard({ from, to }) {
    return sequelize.query(`WITH orders AS (
 SELECT po.id,po.vendor_id,po.expected_date,po.status,MAX(r.received_date) AS received_date,
 COALESCE(SUM(l.ordered_quantity),0) AS ordered_qty,COALESCE(SUM(l.received_quantity),0) AS received_qty
 FROM purchase_orders po LEFT JOIN purchase_order_lines l ON l.purchase_order_id=po.id
 LEFT JOIN purchase_order_receipts r ON r.purchase_order_id=po.id
 WHERE po.status NOT IN ('draft','cancelled') AND po.order_date BETWEEN COALESCE(CAST(:from AS date),'1900-01-01') AND COALESCE(CAST(:to AS date),CURRENT_DATE)
 GROUP BY po.id
), quality AS (
 SELECT po.vendor_id,COUNT(*) FILTER(WHERE ql.status='rejected')::int AS rejected_lines,COUNT(*) FILTER(WHERE ql.status='accepted')::int AS accepted_lines
 FROM purchase_orders po JOIN purchase_order_receipts r ON r.purchase_order_id=po.id JOIN purchase_order_receipt_lines rl ON rl.receipt_id=r.id
 JOIN inventory_quality_inspection_lines ql ON ql.receipt_line_id=rl.id GROUP BY po.vendor_id
)
SELECT v.id AS "vendorId",v.name AS "vendorName",COUNT(o.id)::int AS "orderCount",
COALESCE(100.0*COUNT(o.id) FILTER(WHERE o.expected_date IS NOT NULL AND o.received_date<=o.expected_date)/NULLIF(COUNT(o.id) FILTER(WHERE o.received_date IS NOT NULL),0),0) AS "onTimePercent",
COALESCE(100.0*SUM(o.received_qty)/NULLIF(SUM(o.ordered_qty),0),0) AS "fillRatePercent",
COALESCE(q.rejected_lines,0) AS "rejectedInspectionLines",COALESCE(q.accepted_lines,0) AS "acceptedInspectionLines"
FROM vendors v LEFT JOIN orders o ON o.vendor_id=v.id LEFT JOIN quality q ON q.vendor_id=v.id WHERE v.active=true
GROUP BY v.id,q.rejected_lines,q.accepted_lines ORDER BY "onTimePercent" DESC,"fillRatePercent" DESC,v.name`,
    { replacements: { from: from ?? null, to: to ?? null }, type: QueryTypes.SELECT });
  }
}
