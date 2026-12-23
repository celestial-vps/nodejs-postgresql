import { fn, col, literal, Op, where } from 'sequelize';
import { HRCandidate, HRJobOpening } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const TODAY = literal('CURRENT_DATE');
/** Openings that are open and whose publication window includes today. */
const publishedNow = { status: 'open', openingDate: { [Op.lte]: TODAY }, [Op.or]: [{ closingDate: null }, { closingDate: { [Op.gte]: TODAY } }] };
/** Data access for the public career portal. */
export class PublicCareerRepository {
  async listPublishedOpenings() {
    const rows = await HRJobOpening.findAll({
      attributes: ['id', 'title', 'department', 'employmentType', 'description', 'openingDate', 'closingDate'],
      where: publishedNow,
      order: [['openingDate', 'DESC'], ['title', 'ASC']],
      limit: 100
    });
    return rows.map(plain);
  }
  /** Share-locks a published opening for the application transaction; null when it is not published. */
  findPublishedOpening(id, transaction) {
    return HRJobOpening.findOne({ attributes: ['id'], where: { id, ...publishedNow }, lock: transaction.LOCK.SHARE, transaction }).then(plain);
  }
  async hasApplied(openingId, email, transaction) {
    const count = await HRCandidate.count({ where: { openingId, [Op.and]: [where(fn('lower', col('email')), email.toLowerCase())] }, transaction });
    return count > 0;
  }
  async createApplication(values, transaction) {
    const now = new Date();
    return plain(await HRCandidate.create({ ...values, source: 'career_portal', stage: 'applied', privacyConsentAt: now, appliedAt: now }, { transaction }));
  }
  findApplicationByTokenHash(applicationTokenHash) {
    return HRCandidate.findOne({
      attributes: ['publicApplicationReference', 'stage', 'appliedAt'],
      where: { applicationTokenHash },
      include: [{ model: HRJobOpening, as: 'opening', attributes: ['title'] }]
    }).then(plain);
  }
}
