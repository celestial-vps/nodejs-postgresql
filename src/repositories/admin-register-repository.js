import { col, fn, literal, Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AdminOperationalRecord, ManualTaxSubmission, StoreBranch, SustainabilityEmissionActivity, User } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Records waiting for a decision first, then rejected, approved and closed. */
const REVIEW_PRIORITY = literal("CASE \"AdminOperationalRecord\".\"status\" WHEN 'pending_review' THEN 0 WHEN 'rejected' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END");
const emissionWhere = ({ from, to, branchId }) => ({ activityDate: { [Op.between]: [from, to] }, ...(branchId ? { branchId } : {}) });
/** Data access for the admin operational registers, manual tax submissions and emission activities. */
export class AdminRegisterRepository {
  transaction(work) {
    return sequelize.transaction(work);
  }

  async listOperationalRecords(moduleKey, status) {
    const rows = await AdminOperationalRecord.findAll({
      where: { moduleKey, ...(status === 'all' ? {} : { status }) },
      include: [
        { model: User, as: 'creator', attributes: ['name'], required: true },
        { model: User, as: 'reviewer', attributes: ['name'] }
      ],
      order: [[REVIEW_PRIORITY, 'ASC'], ['createdAt', 'DESC']],
      limit: 500
    });
    return rows.map(plain);
  }
  async createOperationalRecord(values) {
    return plain(await AdminOperationalRecord.create(values));
  }
  findOperationalRecordForUpdate(id, moduleKey, transaction) {
    return AdminOperationalRecord.findOne({ where: { id, moduleKey }, lock: transaction.LOCK.UPDATE, transaction }).then(plain);
  }
  async updateOperationalRecord(id, values, transaction) {
    const [, rows] = await AdminOperationalRecord.update(values, { where: { id }, returning: true, transaction });
    return plain(rows[0]);
  }

  async listTaxSubmissions() {
    const rows = await ManualTaxSubmission.findAll({
      include: [{ model: User, as: 'creator', attributes: ['name'], required: true }],
      order: [['periodStart', 'DESC'], ['createdAt', 'DESC']],
      limit: 500
    });
    return rows.map(plain);
  }
  async createTaxSubmission(values) {
    return plain(await ManualTaxSubmission.create(values));
  }
  findTaxSubmissionForUpdate(id, transaction) {
    return ManualTaxSubmission.findByPk(id, { lock: transaction.LOCK.UPDATE, transaction }).then(plain);
  }
  async updateTaxSubmission(id, values, transaction) {
    const [, rows] = await ManualTaxSubmission.update(values, { where: { id }, returning: true, transaction });
    return plain(rows[0]);
  }

  async listEmissionActivities(filter) {
    const rows = await SustainabilityEmissionActivity.findAll({
      where: { ...emissionWhere(filter), ...(filter.category === 'all' ? {} : { category: filter.category }) },
      include: [{ model: StoreBranch, as: 'branch', attributes: ['name'], required: true }],
      order: [['activityDate', 'DESC'], ['createdAt', 'DESC']],
      limit: 1000
    });
    return rows.map(plain);
  }
  /** Totals per category, largest emitter first; ignores the category filter on purpose. */
  emissionsByCategory(filter) {
    return SustainabilityEmissionActivity.findAll({
      attributes: ['category', [fn('COUNT', col('id')), 'activityCount'], [fn('SUM', col('kg_co2e')), 'kgCo2e']],
      where: emissionWhere(filter),
      group: ['category'],
      order: [[fn('SUM', col('kg_co2e')), 'DESC']],
      raw: true
    });
  }
  /** Exact numeric sum as a string, or null when nothing matches. */
  async totalEmissions(filter) {
    const row = await SustainabilityEmissionActivity.findOne({
      attributes: [[fn('SUM', col('kg_co2e')), 'total']], where: emissionWhere(filter), raw: true
    });
    return row?.total ?? null;
  }
  async createEmissionActivity(values) {
    return plain(await SustainabilityEmissionActivity.create(values));
  }
}
