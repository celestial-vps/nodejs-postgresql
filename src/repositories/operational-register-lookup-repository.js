import { Op } from 'sequelize';
import { AdminOperationalRecord, Customer, Product, ProductCategory, StoreBranch } from '../config/models.js';
import { Sequelize } from 'sequelize';

/**
 * Master-data sources that operational-register `reference` fields pick from.
 * Each option has:
 *   id      - stored alongside the record as `<fieldKey>Id`
 *   value   - readable snapshot stored in the field itself (what the record list shows)
 *   display - text shown in the picker; carries extra detail to tell similar rows apart
 *   fill    - values copied into sibling fields of the same record (e.g. product name for a SKU);
 *             the server enforces these so they always match the master data
 *   prefill - optional starting values the form suggests but the user may change (not enforced)
 */
const like = (term) => ({ [Op.iLike]: `%${term.replace(/[\\%_]/g, (character) => `\\${character}`)}%` });

const sources = {
  products: {
    model: Product,
    attributes: ['id', 'sku', 'name', 'category', 'salePrice'],
    where: (term) => ({ active: true, ...(term ? { [Op.or]: [{ sku: like(term) }, { name: like(term) }] } : {}) }),
    order: [['name', 'ASC']],
    // The current sale price is only a starting point for "previous price"; the user may record an older change.
    option: (row) => ({
      id: row.id,
      value: row.sku,
      display: `${row.sku} · ${row.name}`,
      fill: { productName: row.name, category: row.category },
      prefill: { previousPrice: String(row.salePrice) }
    })
  },
  categories: {
    model: ProductCategory,
    attributes: ['id', 'name'],
    where: (term) => ({ active: true, ...(term ? { name: like(term) } : {}) }),
    order: [['name', 'ASC']],
    option: (row) => ({ id: row.id, value: row.name, display: row.name, fill: {} })
  },
  /** Gift Registry entries recorded in the operational register, excluding rejected ones. */
  giftRegistries: {
    model: AdminOperationalRecord,
    attributes: ['id', 'reference', 'title', 'data'],
    where: (term) => ({
      moduleKey: 'gift-registries',
      status: { [Op.ne]: 'rejected' },
      ...(term ? { [Op.or]: [
        { reference: like(term) }, { title: like(term) },
        Sequelize.where(Sequelize.literal("data->>'ownerName'"), like(term))
      ] } : {})
    }),
    order: [['createdAt', 'DESC']],
    option: (row) => ({
      id: row.id,
      value: row.reference,
      display: [row.reference, row.data?.registryName ?? row.title, row.data?.ownerName].filter(Boolean).join(' · '),
      fill: {
        ownerName: row.data?.ownerName ?? '',
        eventDate: row.data?.eventDate ? String(row.data.eventDate).slice(0, 10) : ''
      }
    })
  },
  customers: {
    model: Customer,
    attributes: ['id', 'name', 'phone', 'email'],
    where: (term) => ({
      active: true,
      ...(term ? { [Op.or]: [{ name: like(term) }, { phone: like(term) }, { email: like(term) }] } : {})
    }),
    order: [['name', 'ASC']],
    option: (row) => ({
      id: row.id,
      value: row.name,
      display: [row.name, row.phone || row.email].filter(Boolean).join(' · '),
      fill: {}
    })
  },
  branches: {
    model: StoreBranch,
    attributes: ['id', 'code', 'name'],
    where: (term) => ({ active: true, ...(term ? { [Op.or]: [{ code: like(term) }, { name: like(term) }] } : {}) }),
    order: [['name', 'ASC']],
    option: (row) => ({ id: row.id, value: row.name, display: `${row.code} · ${row.name}`, fill: {} })
  }
};

export const operationalRegisterLookupSources = Object.freeze(Object.keys(sources));

export class OperationalRegisterLookupRepository {
  async search(sourceName, term = '', limit = 20) {
    const source = sources[sourceName];
    const rows = await source.model.findAll({
      attributes: source.attributes, where: source.where(term.trim()), order: source.order, limit, raw: true
    });
    return rows.map(source.option);
  }

  /** The active row with this id as a picker option, or null when it does not exist or is inactive. */
  async findById(sourceName, id, transaction = undefined) {
    const source = sources[sourceName];
    const row = await source.model.findOne({
      attributes: source.attributes, where: { ...source.where(''), id }, raw: true, transaction
    });
    return row ? source.option(row) : null;
  }
}
