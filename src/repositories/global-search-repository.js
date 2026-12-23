import { Op, Sequelize, col } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AccountingJournal, Customer, Product, Sale, Vendor } from '../config/models.js';

const LIMIT = 30;
const time = (value) => (value ? new Date(value).getTime() : 0);
/** `column::text ILIKE pattern`, for searching uuid columns by a fragment. */
const textMatches = (column, pattern) => Sequelize.where(Sequelize.cast(col(column), 'text'), { [Op.iLike]: pattern });

/**
 * Data access of global-search-service.js. `pattern` is an ILIKE pattern whose %, _ and \ are already escaped
 * with a backslash (PostgreSQL's default LIKE escape character).
 */
export class GlobalSearchRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  /** The 30 most recently changed products, sales, customers, suppliers and journals matching the pattern. */
  async statement(params = {}, transaction = undefined) {
    const like = { [Op.iLike]: params.pattern };
    const common = { raw: true, limit: LIMIT, transaction };
    const [products, sales, customers, vendors, journals] = await Promise.all([
      Product.findAll({
        ...common,
        attributes: ['id', 'name', 'sku', 'category', 'updatedAt'],
        where: { active: true, [Op.or]: [{ name: like }, { sku: like }, { barcode: like }] },
        order: [['updatedAt', 'DESC']]
      }),
      Sale.findAll({
        ...common,
        attributes: ['id', 'paymentReference', 'status', 'createdAt'],
        where: { [Op.or]: [textMatches('Sale.id', params.pattern), { paymentReference: like }] },
        order: [['createdAt', 'DESC']]
      }),
      Customer.findAll({
        ...common,
        attributes: ['id', 'name', 'customerCode', 'companyName', 'customerType', 'updatedAt'],
        where: { active: true, [Op.or]: [{ name: like }, { customerCode: like }, { companyName: like }] },
        order: [['updatedAt', 'DESC']]
      }),
      Vendor.findAll({
        ...common,
        attributes: ['id', 'name', 'email', 'updatedAt'],
        where: { active: true, [Op.or]: [{ name: like }, { email: like }] },
        order: [['updatedAt', 'DESC']]
      }),
      AccountingJournal.findAll({
        ...common,
        attributes: ['id', 'description', 'sourceType', 'entryDate', 'createdAt'],
        where: { [Op.or]: [{ description: like }, { sourceType: like }, textMatches('AccountingJournal.source_id', params.pattern)] },
        order: [['createdAt', 'DESC']]
      })
    ]);
    const results = [
      ...products.map((p) => ({ type: 'product', id: p.id, title: p.name, reference: p.sku, detail: p.category, path: '/admin/products', updatedAt: p.updatedAt })),
      ...sales.map((s) => ({ type: 'sale', id: s.id, title: `Transaksi ${String(s.id).slice(0, 8)}`, reference: s.paymentReference, detail: s.status, path: '/admin/reports/sales', updatedAt: s.createdAt })),
      ...customers.map((c) => ({ type: 'customer', id: c.id, title: c.name, reference: c.customerCode, detail: c.companyName ?? c.customerType ?? 'Pelanggan', path: '/admin/customers', updatedAt: c.updatedAt })),
      ...vendors.map((v) => ({ type: 'supplier', id: v.id, title: v.name, reference: v.email, detail: 'Supplier', path: '/admin/vendors', updatedAt: v.updatedAt })),
      ...journals.map((j) => ({ type: 'journal', id: j.id, title: j.description, reference: j.sourceType, detail: j.entryDate, path: '/admin/accounting/journals', updatedAt: j.createdAt }))
    ];
    return results.sort((a, b) => time(b.updatedAt) - time(a.updatedAt)).slice(0, LIMIT);
  }
}
