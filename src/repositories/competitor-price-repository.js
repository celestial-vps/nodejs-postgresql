import { CompetitorPriceObservation, Product, StoreBranch } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Data access for competitor price observations. */
export class CompetitorPriceRepository {
  async list({ productId, limit }) {
    const rows = await CompetitorPriceObservation.findAll({
      where: productId ? { productId } : {},
      include: [
        { model: Product, as: 'product', attributes: ['sku', 'name', 'salePrice'], required: true },
        { model: StoreBranch, as: 'branch', attributes: ['name'] }
      ],
      order: [['observedOn', 'DESC'], ['createdAt', 'DESC']],
      limit
    });
    return rows.map(plain);
  }
  async isActiveProduct(id) {
    return (await Product.count({ where: { id, active: true } })) > 0;
  }
  async create(values) {
    return plain(await CompetitorPriceObservation.create(values));
  }
  /** Returns false when the observation does not exist. */
  async update(id, values) {
    const [count] = await CompetitorPriceObservation.update(values, { where: { id } });
    return count > 0;
  }
  async remove(id) {
    return (await CompetitorPriceObservation.destroy({ where: { id } })) > 0;
  }
}
