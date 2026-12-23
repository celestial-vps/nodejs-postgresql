import { AccountingOpenItem, AccountingTaxWithholding, Vendor } from '../config/models.js';

const toRow = (record) => {
  const row = typeof record.get === 'function' ? record.get({ plain: true }) : record;
  return {
    id: row.id,
    taxType: row.taxType,
    category: row.category,
    objectCode: row.objectCode ?? null,
    baseAmount: String(row.baseAmount),
    rate: String(row.rate),
    amount: String(row.amount),
    vendorId: row.vendorId,
    vendorName: row.vendor?.name ?? null,
    vendorNpwp: row.vendorNpwp ?? null,
    vendorNitku: row.vendorNitku ?? null,
    vendorTaxName: row.vendorTaxName,
    withoutTaxId: Boolean(row.withoutTaxId),
    taxPeriod: row.taxPeriod,
    withheldAt: row.withheldAt,
    certificateNumber: row.certificateNumber ?? null,
    journalId: row.journalId,
    invoiceReference: row.openItem?.reference ?? null
  };
};

/** Data access for PPh withholdings (accounting_tax_withholdings). */
export class TaxWithholdingRepository {
  create(values, transaction) {
    return AccountingTaxWithholding.create(values, { transaction });
  }

  async listByPeriod({ taxType, period, vendorId = null }) {
    const records = await AccountingTaxWithholding.findAll({
      where: { taxType, taxPeriod: period, ...(vendorId ? { vendorId } : {}) },
      include: [
        { model: Vendor, as: 'vendor', attributes: ['name'] },
        { model: AccountingOpenItem, as: 'openItem', attributes: ['reference'] }
      ],
      order: [['withheldAt', 'ASC'], [{ model: Vendor, as: 'vendor' }, 'name', 'ASC'], ['createdAt', 'ASC']]
    });
    return records.map(toRow);
  }

  /** Returns the updated row, or null when the id is unknown. */
  async setCertificateNumber(id, certificateNumber) {
    const [count] = await AccountingTaxWithholding.update({ certificateNumber }, { where: { id } });
    if (!count) return null;
    return { id, certificateNumber };
  }
}
