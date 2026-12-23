import { Op } from 'sequelize';
import { AccountingOpenItem, AccountingOpenItemPayment, Vendor } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Data access for the accounts payable aging report. Dates are ISO `YYYY-MM-DD` strings. */
export class PayablesAgingRepository {
  /**
   * Supplier invoices issued on or before `asOf` that may still be owed on that date: not fully paid today, or
   * paid in full only after `asOf`. Each comes with its vendor and the payments dated on or before `asOf`.
   */
  async listOwedAsOf({ asOf, vendorId = null }) {
    const paidLater = await AccountingOpenItemPayment.findAll({
      attributes: ['openItemId'],
      where: { paidAt: { [Op.gt]: asOf } },
      include: [{ model: AccountingOpenItem, as: 'openItem', attributes: [], required: true, where: { kind: 'payable', status: 'paid' } }],
      raw: true
    });
    const paidLaterIds = [...new Set(paidLater.map((row) => row.openItemId))];
    const rows = await AccountingOpenItem.findAll({
      attributes: ['id', 'vendorId', 'reference', 'description', 'issueDate', 'dueDate', 'total'],
      where: {
        kind: 'payable',
        issueDate: { [Op.lte]: asOf },
        ...(vendorId ? { vendorId } : {}),
        [Op.or]: [{ status: { [Op.in]: ['open', 'partial'] } }, ...(paidLaterIds.length ? [{ id: { [Op.in]: paidLaterIds } }] : [])]
      },
      include: [
        { model: Vendor, attributes: ['id', 'name'], as: 'vendor' },
        { model: AccountingOpenItemPayment, as: 'payments', attributes: ['amount', 'paidAt'], where: { paidAt: { [Op.lte]: asOf } }, required: false }
      ],
      order: [['dueDate', 'ASC NULLS LAST'], ['issueDate', 'ASC']]
    });
    return rows.map(plain);
  }
}
