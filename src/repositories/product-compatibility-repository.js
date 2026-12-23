import { Op } from 'sequelize';
import { Product, ProductCompatibility } from '../config/models.js';

/** Data access for product_compatibilities. A pair is symmetric but stored once, in either direction. */
export class ProductCompatibilityRepository {
  /** Pairs involving the product, each returned with the product on the other side. */
  async listForProduct(productId) {
    const pairs = await ProductCompatibility.findAll({
      where: { [Op.or]: [{ productId }, { compatibleProductId: productId }] },
      include: [
        { model: Product, as: 'product', attributes: ['id', 'name', 'sku', 'active', 'stock'] },
        { model: Product, as: 'compatibleProduct', attributes: ['id', 'name', 'sku', 'active', 'stock'] }
      ]
    });
    return pairs
      .map((pair) => {
        const other = pair.productId === productId ? pair.compatibleProduct : pair.product;
        return {
          id: pair.id, note: pair.note ?? null, createdAt: pair.createdAt,
          productId: other.id, name: other.name, sku: other.sku, active: other.active, stock: other.stock
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.productId.localeCompare(b.productId));
  }

  /** Finds the pair in either direction. */
  findPair(productId, otherProductId) {
    return ProductCompatibility.findOne({
      where: {
        [Op.or]: [
          { productId, compatibleProductId: otherProductId },
          { productId: otherProductId, compatibleProductId: productId }
        ]
      }
    });
  }

  create(values) {
    return ProductCompatibility.create(values);
  }

  async updateNote(id, note) {
    await ProductCompatibility.update({ note }, { where: { id } });
    return ProductCompatibility.findByPk(id);
  }

  async remove(id) {
    return (await ProductCompatibility.destroy({ where: { id } })) > 0;
  }
}
