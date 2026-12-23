import { Op } from 'sequelize';
import { SalesQuotation } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Data access for sales quotations. */
export class SalesQuotationRepository {
  transaction(work) {
    return SalesQuotation.sequelize.transaction(work);
  }
  async list({ status, search, limit }) {
    const pattern = `%${search}%`;
    const rows = await SalesQuotation.findAll({
      where: {
        ...(status === 'all' ? {} : { status }),
        ...(search ? { [Op.or]: [{ customerName: { [Op.iLike]: pattern } }, { quoteNumber: { [Op.iLike]: pattern } }] } : {})
      },
      order: [['issuedOn', 'DESC'], ['createdAt', 'DESC']],
      limit
    });
    return rows.map(plain);
  }
  async create(values) {
    return plain(await SalesQuotation.create(values));
  }
  /** Updates a draft; returns null when the quotation is unknown or no longer a draft. */
  async updateDraft(id, values) {
    const [, rows] = await SalesQuotation.update(values, { where: { id, status: 'draft' }, returning: true });
    return rows.length ? plain(rows[0]) : null;
  }
  findForUpdate(id, transaction) {
    return SalesQuotation.findByPk(id, { attributes: ['id', 'status', 'validUntil'], lock: transaction.LOCK.UPDATE, transaction }).then(plain);
  }
  async setStatus(id, status, transaction) {
    const [, rows] = await SalesQuotation.update({ status }, { where: { id }, returning: true, transaction });
    return plain(rows[0]);
  }
  async deleteDraft(id) {
    return (await SalesQuotation.destroy({ where: { id, status: 'draft' } })) > 0;
  }
}
