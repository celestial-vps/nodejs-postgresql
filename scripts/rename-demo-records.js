import { sequelize } from '../src/config/database.js';
import { Op } from 'sequelize';
import { Customer, Equipment, HREmployee, Product, ProductCategory, ProductVariant, RawMaterial, User, Vendor } from '../src/config/models.js';
import { customerNames, equipmentNames, productCatalog, productCategoryNames, rawMaterialNames, salesmanNames, vendorNames } from './realistic-demo-data.js';

const pad = (value) => String(value).padStart(2, '0');
const parentProductCount = productCatalog.length;
let updated = { customers: 0, salespeople: 0, vendors: 0, rawMaterials: 0, equipment: 0, categories: 0, products: 0, variants: 0 };

try {
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    const categoryByName = new Map();
    for (const name of productCategoryNames) {
      const [category] = await ProductCategory.findOrCreate({
        where: { name },
        defaults: { name, description: null, active: true },
        transaction,
      });
      categoryByName.set(name, category);
    }

    for (let index = 1; index <= customerNames.length; index += 1) {
      const customer = await Customer.findOne({ where: { email: `seed.customer${pad(index)}@example.test` }, transaction });
      if (customer) {
        await customer.update({ name: customerNames[index - 1] }, { transaction });
        updated.customers += 1;
      }
      const email = `seed.salesman${pad(index)}@example.test`;
      const salesperson = await User.findOne({ where: { email }, transaction });
      if (salesperson) {
        await salesperson.update({ name: salesmanNames[index - 1] }, { transaction });
        const employee = await HREmployee.findOne({ where: { userId: salesperson.id }, transaction });
        if (employee) await employee.update({ fullName: salesmanNames[index - 1] }, { transaction });
        updated.salespeople += 1;
      }
      const vendor = await Vendor.findOne({ where: { email: `seed.vendor${pad(index)}@example.test` }, transaction });
      if (vendor) {
        await vendor.update({ name: vendorNames[index - 1] }, { transaction });
        updated.vendors += 1;
      }
      const rawMaterial = await RawMaterial.findOne({ where: { sku: `SEED-RM-${pad(index)}` }, transaction });
      if (rawMaterial) {
        await rawMaterial.update({ name: rawMaterialNames[index - 1] }, { transaction });
        updated.rawMaterials += 1;
      }
      const equipment = await Equipment.findOne({ where: { serialNumber: `SEED-EQ-${pad(index)}` }, transaction });
      if (equipment) {
        await equipment.update({ name: equipmentNames[index - 1] }, { transaction });
        updated.equipment += 1;
      }
    }

    const [deactivatedCategories] = await ProductCategory.update({ active: false }, {
      where: { name: { [Op.iLike]: 'Kategori Demo %' }, active: true },
      transaction,
    });
    updated.categories = deactivatedCategories;

    for (let parentIndex = 1; parentIndex <= parentProductCount; parentIndex += 1) {
      const definition = productCatalog[parentIndex - 1];
      const category = categoryByName.get(definition.category);
      const parentSku = `SEED-PROD-${pad(parentIndex)}`;
      const parent = await Product.findOne({ where: { sku: parentSku }, transaction });
      if (!parent) continue;
      await parent.update({ name: definition.name, category: definition.category, categoryId: category.id }, { transaction });
      updated.products += 1;

      for (let variantIndex = 0; variantIndex < definition.variants.length; variantIndex += 1) {
        const sequence = parentProductCount + ((parentIndex - 1) * 4) + variantIndex + 1;
        const product = await Product.findOne({ where: { sku: `SEED-PROD-${pad(sequence)}` }, transaction });
        if (!product) continue;
        const variantName = definition.variants[variantIndex];
        const attributes = { varian: variantName };
        await product.update({
          name: `${definition.name} - ${variantName}`,
          category: definition.category,
          categoryId: category.id,
          variantAttributes: attributes,
        }, { transaction });
        const relation = await ProductVariant.findOne({ where: { variantProductId: product.id }, transaction });
        if (relation) {
          await relation.update({ productId: parent.id, attributes }, { transaction });
          updated.variants += 1;
        }
      }
    }
  });
  console.info(`Nama data demo diperbarui: ${updated.customers} customer, ${updated.salespeople} sales, ${updated.vendors} vendor, ${updated.rawMaterials} bahan baku, ${updated.equipment} peralatan, ${updated.products} produk, ${updated.variants} product variant; ${updated.categories} kategori dummy dinonaktifkan.`);
} finally {
  await sequelize.close();
}
