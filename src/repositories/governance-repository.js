import { fn, col, literal, Op, QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  AccessReviewCampaign, AccessReviewItem, Product, RawMaterial, ReportKpiDefinition, SensitiveExportRequest,
  StorefrontAnalyticsEvent, SupplierContract, SupplierContractLine, User, UserRole, Vendor
} from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const FUNNEL_ORDER = ['visit', 'product_view', 'add_to_cart', 'checkout_started'];
const funnelRank = (eventName) => {
  const index = FUNNEL_ORDER.indexOf(eventName);
  return index === -1 ? FUNNEL_ORDER.length : index;
};
/** Inclusive date range [from, to] expressed as a half-open timestamp range ending the day after `to`. */
const dayRange = (from, to) => {
  const end = new Date(to);
  end.setUTCDate(end.getUTCDate() + 1);
  return { [Op.gte]: new Date(from), [Op.lt]: end };
};
/**
 * Data access for governance and analytics. Simple reads and writes use the models;
 * the KPI summary, sales anomaly and basket affinity reports stay as SQL because they
 * depend on lateral joins, window-like baselines and self joins.
 */
export class GovernanceRepository {
  async listAccessReviews() {
    const rows = await AccessReviewCampaign.findAll({
      attributes: [
        'id', 'name', 'status', 'dueAt', 'createdAt',
        [fn('COUNT', col('items.id')), 'itemCount'],
        [fn('COUNT', col('items.decision')), 'reviewedCount']
      ],
      include: [{ model: AccessReviewItem, as: 'items', attributes: [] }],
      group: ['AccessReviewCampaign.id'],
      order: [['createdAt', 'DESC']],
      limit: 100,
      subQuery: false,
      raw: true
    });
    return rows.map((row) => ({ ...row, itemCount: Number(row.itemCount), reviewedCount: Number(row.reviewedCount) }));
  }
  /** Creates the campaign and snapshots every active user with a role in the same transaction. */
  createAccessReview({ name, dueAt, createdBy }) {
    return sequelize.transaction(async (transaction) => {
      const campaign = await AccessReviewCampaign.create({ name, dueAt, createdBy }, { transaction });
      const users = await User.findAll({
        where: { active: true },
        attributes: ['id'],
        include: [{ model: UserRole, as: 'roleRecord', attributes: ['code'], required: true }],
        transaction
      });
      await AccessReviewItem.bulkCreate(
        users.map((user) => ({ campaignId: campaign.id, userId: user.id, roleCode: user.roleRecord.code, branchIds: [] })),
        { transaction }
      );
      return campaign.id;
    });
  }
  async listAccessReviewItems(campaignId) {
    const items = await AccessReviewItem.findAll({
      where: { campaignId },
      include: [{ model: User, as: 'user', attributes: ['name', 'email'], required: true }],
      order: [[{ model: User, as: 'user' }, 'email', 'ASC']]
    });
    return items.map(plain);
  }
  /**
   * Records a decision while the campaign is open. The campaign row is share-locked so a
   * concurrent completion cannot close it between the check and the update.
   * Returns false when the item is unknown or its campaign is no longer open.
   */
  decideAccessReviewItem(itemId, { decision, note, reviewedBy }) {
    return sequelize.transaction(async (transaction) => {
      const item = await AccessReviewItem.findByPk(itemId, { attributes: ['id', 'campaignId'], transaction });
      if (!item) return false;
      const campaign = await AccessReviewCampaign.findOne({
        where: { id: item.campaignId, status: 'open' }, lock: transaction.LOCK.SHARE, transaction
      });
      if (!campaign) return false;
      await item.update({ decision, decisionNote: note, reviewedBy, reviewedAt: new Date() }, { transaction });
      return true;
    });
  }
  /** Closes an open campaign once no item is undecided. Returns false otherwise. */
  completeAccessReview(campaignId) {
    return sequelize.transaction(async (transaction) => {
      const campaign = await AccessReviewCampaign.findOne({
        where: { id: campaignId, status: 'open' }, lock: transaction.LOCK.UPDATE, transaction
      });
      if (!campaign) return false;
      const pending = await AccessReviewItem.count({ where: { campaignId, decision: null }, transaction });
      if (pending > 0) return false;
      await campaign.update({ status: 'completed', completedAt: new Date() }, { transaction });
      return true;
    });
  }

  async listSensitiveExports() {
    const rows = await SensitiveExportRequest.findAll({ order: [['createdAt', 'DESC']], limit: 200 });
    return rows.map(plain);
  }
  async createSensitiveExport({ requesterId, exportType, filters, reason }) {
    const row = await SensitiveExportRequest.create({ requesterId, exportType, filters, reason });
    return row.id;
  }
  /** Single conditional update so two approvers cannot both decide. Returns null when nothing matched. */
  async decideSensitiveExport(id, { decision, note, approverId }) {
    const [, rows] = await SensitiveExportRequest.update(
      { status: decision, approverId, decisionNote: note, approvedAt: decision === 'approved' ? fn('now') : null },
      { where: { id, status: 'pending', requesterId: { [Op.ne]: approverId } }, returning: true }
    );
    return rows.length ? plain(rows[0]) : null;
  }
  /** Marks an approved, unexpired request as used by someone other than its approver. Returns null otherwise. */
  async consumeSensitiveExport(id, executorId) {
    const [, rows] = await SensitiveExportRequest.update(
      { status: 'completed', completedAt: fn('now') },
      {
        where: { id, status: 'approved', expiresAt: { [Op.gt]: fn('now') }, approverId: { [Op.ne]: executorId } },
        returning: true
      }
    );
    return rows.length ? plain(rows[0]) : null;
  }

  async listKpis() {
    const rows = await ReportKpiDefinition.findAll({ order: [['displayOrder', 'ASC'], ['label', 'ASC']] });
    return rows.map(plain);
  }
  async createKpi(values) {
    return plain(await ReportKpiDefinition.create(values));
  }
  summarizeKpis({ from, to }) {
    return sequelize.query(`WITH sale_data AS (SELECT s.id,s.total,COALESCE(i.units,0) AS units,COALESCE(i.margin,0) AS margin,EXISTS(SELECT 1 FROM sale_returns r WHERE r.sale_id=s.id) AS returned
   FROM sales s LEFT JOIN LATERAL (SELECT sum(si.quantity) AS units,sum(si.line_total-si.quantity*COALESCE(p.cost_price,0)) AS margin FROM sale_items si LEFT JOIN products p ON p.id=si.product_id WHERE si.sale_id=s.id) i ON true
   WHERE s.status='done' AND s.created_at>=:from AND s.created_at<CAST(:to AS date)+interval '1 day')
   SELECT d.code,d.label,d.metric,CASE d.metric WHEN 'sales_net' THEN COALESCE(SUM(s.total),0) WHEN 'sales_count' THEN COUNT(s.id)
   WHEN 'average_order_value' THEN COALESCE(AVG(s.total),0) WHEN 'units_sold' THEN COALESCE(SUM(s.units),0) WHEN 'gross_margin' THEN COALESCE(SUM(s.margin),0)
   WHEN 'return_rate' THEN COALESCE(100.0*COUNT(*) FILTER(WHERE s.returned)/NULLIF(COUNT(s.id),0),0) ELSE 0 END AS value
   FROM report_kpi_definitions d LEFT JOIN sale_data s ON true WHERE d.active=true GROUP BY d.id ORDER BY d.display_order,d.label`,
    { replacements: { from, to }, type: QueryTypes.SELECT });
  }
  /** Days in the last week whose completed sales deviate two or more standard deviations from the 35-day baseline. */
  listSalesAnomalies() {
    return sequelize.query(`WITH daily AS (SELECT date_trunc('day',created_at)::date AS day,sum(total)::numeric AS sales,count(*)::int AS count FROM sales WHERE status='done' AND created_at>=now()-interval '35 days' GROUP BY 1), baseline AS (SELECT avg(sales) AS mean,stddev_pop(sales) AS deviation FROM daily WHERE day<current_date-interval '1 day') SELECT d.day,d.sales,d.count,b.mean AS "baselineMean",CASE WHEN b.deviation>0 THEN (d.sales-b.mean)/b.deviation ELSE 0 END AS "zScore" FROM daily d CROSS JOIN baseline b WHERE d.day>=current_date-interval '7 days' AND b.mean>0 AND abs(CASE WHEN b.deviation>0 THEN (d.sales-b.mean)/b.deviation ELSE 0 END)>=2 ORDER BY d.day DESC`,
    { type: QueryTypes.SELECT });
  }

  /** Inserts the event unless the (session, event id) pair was already recorded. */
  async recordStorefrontEvent(values) {
    await StorefrontAnalyticsEvent.bulkCreate([values], { ignoreDuplicates: true });
  }
  async storefrontFunnel({ from, to }) {
    const rows = await StorefrontAnalyticsEvent.findAll({
      attributes: ['eventName', [fn('COUNT', fn('DISTINCT', col('session_hash'))), 'sessions']],
      where: { occurredAt: dayRange(from, to) },
      group: ['eventName'],
      raw: true
    });
    return rows
      .map((row) => ({ eventName: row.eventName, sessions: Number(row.sessions) }))
      .sort((a, b) => funnelRank(a.eventName) - funnelRank(b.eventName));
  }
  /** Product pairs bought together most often in the last 90 days. */
  storefrontAffinity() {
    return sequelize.query(`SELECT x."productA",x."productB",pa.name AS "productAName",pb.name AS "productBName",x."sharedOrders" FROM (SELECT a.product_id AS "productA",b.product_id AS "productB",count(DISTINCT a.sale_id)::int AS "sharedOrders" FROM sale_items a JOIN sale_items b ON a.sale_id=b.sale_id AND a.product_id<b.product_id WHERE a.created_at>=now()-interval '90 days' GROUP BY a.product_id,b.product_id ORDER BY "sharedOrders" DESC LIMIT 100) x LEFT JOIN products pa ON pa.id=x."productA" LEFT JOIN products pb ON pb.id=x."productB" ORDER BY x."sharedOrders" DESC`,
    { type: QueryTypes.SELECT });
  }

  /** Lines of contracts that are active today, cheapest first per item. */
  async listActiveContractPrices(itemType) {
    const itemKey = itemType === 'product' ? 'productId' : 'rawMaterialId';
    const today = literal('CURRENT_DATE');
    const lines = await SupplierContractLine.findAll({
      where: { [itemKey]: { [Op.ne]: null } },
      include: [
        {
          model: SupplierContract,
          as: 'contract',
          required: true,
          attributes: ['startDate', 'endDate', 'paymentTermDays'],
          where: { status: 'active', startDate: { [Op.lte]: today }, endDate: { [Op.gte]: today } },
          include: [{ model: Vendor, as: 'vendor', required: true, attributes: ['id', 'name'] }]
        },
        { model: Product, as: 'product', attributes: ['name'] },
        { model: RawMaterial, as: 'rawMaterial', attributes: ['name'] }
      ],
      order: [[itemKey, 'ASC'], ['unitCost', 'ASC']]
    });
    return lines.map((line) => ({ ...plain(line), itemId: line[itemKey] }));
  }
}
