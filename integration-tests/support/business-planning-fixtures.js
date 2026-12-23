// Fixture data for the business-planning baseline reports: two branches with finished sales one and two months ago
// (and one in the current month, which baselines leave out). Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import { sequelize } from '../../src/config/database.js';
import { InventoryWarehouse, Product, Sale, SaleItem, StoreBranch } from '../../src/config/models.js';

export async function createBusinessPlanningFixtures(userId, transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const branch = (suffix) => StoreBranch.create({ code: `IT-${key}${suffix}`, name: `IT Cabang ${key}${suffix}` }, options);
  const [north, south] = [await branch('N'), await branch('S')];
  const warehouse = (branchRow) => InventoryWarehouse.create({ code: `IT-${branchRow.code.slice(3)}`, name: `IT Gudang ${branchRow.code}`, branchId: branchRow.id }, options);
  const [northWarehouse, southWarehouse] = [await warehouse(north), await warehouse(south)];
  const product = (name, category, salePrice, costPrice) => Product.create({ name: `IT ${name} ${key}`, sku: `IT-${name}-${key}`, category, salePrice, costPrice, unit: 'pcs' }, options);
  const [tool, food] = [await product('Bor', 'Alat', 100, 90), await product('Roti', 'Makanan', 10, 4)];
  const sale = async (warehouseRow, monthsAgo, subtotal, discountAmount, lines) => {
    const row = await Sale.create({
      userId, warehouseId: warehouseRow.id, subtotal, discountType: 'amount', discountValue: discountAmount, discountAmount, taxRate: 0, taxAmount: 0,
      total: subtotal - discountAmount, amountPaid: subtotal - discountAmount, changeDue: 0, status: 'done'
    }, options);
    for (const [productRow, quantity, lineTotal, costPrice] of lines) {
      await SaleItem.create({ saleId: row.id, productId: productRow.id, productName: productRow.name, sku: productRow.sku, unitPrice: lineTotal / quantity, quantity, lineTotal, costPrice }, options);
    }
    await sequelize.query(`UPDATE sales SET created_at = date_trunc('month', CURRENT_DATE) - (:monthsAgo * INTERVAL '1 month') + INTERVAL '3 days' WHERE id = :id`,
      { replacements: { monthsAgo, id: row.id }, transaction });
    return row;
  };
  await sale(northWarehouse, 1, 200, 20, [[tool, 1, 100, 90], [food, 10, 100, 4]]);
  await sale(northWarehouse, 2, 50, 0, [[food, 5, 50, 4]]);
  await sale(southWarehouse, 1, 300, 0, [[tool, 3, 300, 90]]);
  await sale(northWarehouse, 0, 999, 0, [[tool, 1, 999, 90]]);
  return { north, south, tool, food };
}
