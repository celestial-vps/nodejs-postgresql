import { fn, col, Op } from 'sequelize';
import {
  AccountingAccount, AccountingJournal, AccountingJournalLine, Sale, SaleReturn, VatInputInvoice
} from '../config/models.js';

const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const amount = (value) => (value === null || value === undefined ? '0.00' : Number(value).toFixed(2));

/** Data access for the VAT return: input invoices plus the output-VAT aggregates. */
export class VatRepository {
  createInputInvoice(values) {
    return VatInputInvoice.create(values).then(plain);
  }

  findActiveInputInvoiceByNumber(taxInvoiceNumber) {
    return VatInputInvoice.findOne({ where: { taxInvoiceNumber, status: 'active' } }).then(plain);
  }

  async listInputInvoices({ creditPeriod, includeVoid = false }) {
    const records = await VatInputInvoice.findAll({
      where: { creditPeriod, ...(includeVoid ? {} : { status: 'active' }) },
      order: [['taxInvoiceDate', 'ASC'], ['taxInvoiceNumber', 'ASC']]
    });
    return records.map(plain);
  }

  /** Returns the voided invoice, or null when it is unknown or already void. */
  async voidInputInvoice(id, { reason, voidedBy }) {
    const [count] = await VatInputInvoice.update(
      { status: 'void', voidReason: reason, voidedBy },
      { where: { id, status: 'active' } }
    );
    return count ? plain(await VatInputInvoice.findByPk(id)) : null;
  }

  async sumInputVat(creditPeriod) {
    const row = await VatInputInvoice.findOne({
      where: { creditPeriod, status: 'active' },
      attributes: [[fn('COUNT', col('id')), 'count'], [fn('SUM', col('dpp')), 'dpp'], [fn('SUM', col('vat_amount')), 'vat']],
      raw: true
    });
    return { count: Number(row?.count ?? 0), dpp: amount(row?.dpp), vat: amount(row?.vat) };
  }

  /** Completed POS sales in [from, to): DPP is the subtotal after discount, before VAT. */
  async sumPosSales({ from, to }) {
    const row = await Sale.findOne({
      where: { status: 'done', createdAt: { [Op.gte]: from, [Op.lt]: to } },
      attributes: [
        [fn('COUNT', col('id')), 'count'],
        [fn('SUM', col('subtotal')), 'subtotal'],
        [fn('SUM', col('discount_amount')), 'discount'],
        [fn('SUM', col('tax_amount')), 'vat']
      ],
      raw: true
    });
    return {
      count: Number(row?.count ?? 0),
      dpp: amount(Number(row?.subtotal ?? 0) - Number(row?.discount ?? 0)),
      vat: amount(row?.vat)
    };
  }

  /** Sales returns in [from, to) reduce output VAT in the period of the return. */
  async sumSalesReturns({ from, to }) {
    const row = await SaleReturn.findOne({
      where: { createdAt: { [Op.gte]: from, [Op.lt]: to } },
      attributes: [[fn('COUNT', col('id')), 'count'], [fn('SUM', col('revenue_amount')), 'dpp'], [fn('SUM', col('tax_amount')), 'vat']],
      raw: true
    });
    return { count: Number(row?.count ?? 0), dpp: amount(row?.dpp), vat: amount(row?.vat) };
  }

  /**
   * Customer invoices issued in the period: VAT is the credit to the tax account in the invoice journal,
   * DPP is the credit to the revenue account.
   */
  async sumReceivableInvoices({ fromDate, toDateExclusive, taxAccountCode, revenueAccountCode }) {
    const lines = await AccountingJournalLine.findAll({
      attributes: ['credit', 'journalId'],
      include: [
        {
          model: AccountingJournal, as: 'journal', attributes: [], required: true,
          where: { sourceType: 'receivable_invoice', entryDate: { [Op.gte]: fromDate, [Op.lt]: toDateExclusive } }
        },
        { model: AccountingAccount, as: 'account', attributes: ['code'], required: true, where: { code: { [Op.in]: [taxAccountCode, revenueAccountCode] } } }
      ],
      raw: true,
      nest: true
    });
    let dpp = 0; let vat = 0;
    const journals = new Set();
    for (const line of lines) {
      journals.add(line.journalId);
      if (line.account.code === taxAccountCode) vat += Number(line.credit);
      else dpp += Number(line.credit);
    }
    return { count: journals.size, dpp: amount(dpp), vat: amount(vat) };
  }
}
