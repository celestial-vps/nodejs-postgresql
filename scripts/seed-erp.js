import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import {
  Customer,
  Equipment,
  InventoryLoss,
  Product,
  ProductCategory,
  Purchase,
  PurchaseItem,
  RawMaterial,
  User,
  UserRole,
  Vendor
} from '../src/config/models.js';

const recordCount = 15;
const productCount = 100;
const productCategoryCount = 15;
const pad = (value) => String(value).padStart(2, '0');

async function seedErp(transaction) {
  const salesmanRole = await UserRole.findOne({
    where: { code: 'salesman', active: true },
    transaction
  });
  if (!salesmanRole) {
    throw new Error('Active salesman role not found. Run npm run db:migrate and npm run db:seed-roles first.');
  }

  const salesmen = [];
  for (let index = 1; index <= recordCount; index += 1) {
    const email = `seed.salesman${pad(index)}@example.test`;
    const name = `Seed Salesman ${pad(index)}`;
    const [salesman] = await User.findOrCreate({
      where: { email },
      defaults: {
        name,
        email,
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12),
        role: 'salesman',
        roleId: salesmanRole.id,
        active: true
      },
      transaction
    });
    if (salesman.role !== 'salesman' || salesman.roleId !== salesmanRole.id || !salesman.active) {
      await salesman.update(
        { role: 'salesman', roleId: salesmanRole.id, active: true },
        { transaction }
      );
    }
    salesmen.push(salesman);
  }

  const categories = [];
  for (let index = 1; index <= productCategoryCount; index += 1) {
    const name = index === 1 ? 'Minuman' : `Kategori Demo ${pad(index)}`;
    const [category] = await ProductCategory.findOrCreate({
      where: { name },
      defaults: { name, description: null, active: true },
      transaction
    });
    categories.push(category);
  }

  for (let index = 1; index <= productCount; index += 1) {
    const suffix = pad(index);
    const category = categories[index <= recordCount
      ? 0
      : 1 + ((index - recordCount - 1) % (productCategoryCount - 1))];
    await Product.findOrCreate({
      where: { sku: `SEED-PROD-${suffix}` },
      defaults: {
        name: `Seed Product ${suffix}`,
        sku: `SEED-PROD-${suffix}`,
        ...(index <= recordCount ? { barcode: `8991000000${String(index).padStart(3, '0')}` } : {}),
        category: category.name,
        categoryId: category.id,
        salePrice: (15000 + index * 2500).toFixed(2),
        costPrice: (9000 + index * 1500).toFixed(2),
        stock: index * 5,
        minStock: 5,
        unit: 'pcs',
        active: true
      },
      transaction
    });
  }

  for (let index = 1; index <= recordCount; index += 1) {
    const suffix = pad(index);
    const product = await Product.findOne({
      where: { sku: `SEED-PROD-${suffix}` },
      transaction
    });
    if (!product) {
      throw new Error(`Seed product SEED-PROD-${suffix} was not created.`);
    }
    const [vendor] = await Vendor.findOrCreate({
      where: { name: `Seed Vendor ${suffix}` },
      defaults: {
        name: `Seed Vendor ${suffix}`,
        phone: `+62813000000${suffix}`,
        email: `seed.vendor${suffix}@example.test`,
        address: `Alamat Vendor ${suffix}`,
        notes: 'Data seed',
        active: true
      },
      transaction
    });

    const [rawMaterial] = await RawMaterial.findOrCreate({
      where: { sku: `SEED-RM-${suffix}` },
      defaults: {
        sku: `SEED-RM-${suffix}`,
        name: `Seed Raw Material ${suffix}`,
        category: index % 2 === 0 ? 'Kemasan' : 'Bahan Pokok',
        unit: index % 2 === 0 ? 'pcs' : 'kg',
        stock: index * 2,
        reorderLevel: 5,
        unitCost: (10000 + index * 500).toFixed(2),
        active: true
      },
      transaction
    });

    await Equipment.findOrCreate({
      where: { serialNumber: `SEED-EQ-${suffix}` },
      defaults: {
        name: `Seed Equipment ${suffix}`,
        category: index % 2 === 0 ? 'Peralatan' : 'Mesin',
        serialNumber: `SEED-EQ-${suffix}`,
        purchaseDate: `2026-01-${pad(index)}`,
        purchaseCost: (250000 + index * 10000).toFixed(2),
        location: `Area ${suffix}`,
        status: 'active',
        notes: 'Data seed',
        active: true
      },
      transaction
    });

    await Customer.findOrCreate({
      where: { email: `seed.customer${suffix}@example.test` },
      defaults: {
        name: `Seed Customer ${suffix}`,
        phone: `+62812000000${suffix}`,
        email: `seed.customer${suffix}@example.test`,
        address: `Alamat Customer ${suffix}`,
        notes: 'Data seed',
        salesmanId: salesmen[index - 1].id,
        active: true
      },
      transaction
    });

    const invoiceNumber = `SEED-PO-${suffix}`;
    const [purchase, purchaseCreated] = await Purchase.findOrCreate({
      where: { invoiceNumber },
      defaults: {
        vendorId: vendor.id,
        purchaseDate: `2026-02-${pad(index)}`,
        invoiceNumber,
        total: (Number(rawMaterial.unitCost) * 2).toFixed(2),
        notes: 'Data seed'
      },
      transaction
    });
    if (purchaseCreated) {
      await PurchaseItem.create({
        purchaseId: purchase.id,
        rawMaterialId: rawMaterial.id,
        materialName: rawMaterial.name,
        sku: rawMaterial.sku,
        quantity: 2,
        unitCost: rawMaterial.unitCost,
        lineTotal: (Number(rawMaterial.unitCost) * 2).toFixed(2)
      }, { transaction });
      await rawMaterial.increment('stock', { by: 2, transaction });
    }

    const lossNotes = `seed-erp-inventory-loss-${suffix}`;
    const [loss, lossCreated] = await InventoryLoss.findOrCreate({
      where: { notes: lossNotes },
      defaults: {
        inventoryType: 'product',
        productId: product.id,
        itemName: `Seed Product ${suffix}`,
        quantity: 1,
        unitCost: (9000 + index * 1500).toFixed(2),
        totalCost: (9000 + index * 1500).toFixed(2),
        reason: 'damaged',
        occurredAt: `2026-03-${pad(index)}`,
        notes: lossNotes,
        actorId: salesmen[0].id
      },
      transaction
    });
    if (lossCreated) {
      if (Number(product.stock) < 1) {
        await product.update({ stock: index * 5 }, { transaction });
      }
      await product.decrement('stock', { by: 1, transaction });
    }
  }
}

try {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed cannot run when NODE_ENV=production.');
  }
  await sequelize.authenticate();
  await sequelize.transaction(async (transaction) => {
    await seedErp(transaction);
  });
  console.info('ERP seed complete: 100 products, 15 product categories, 15 salesmen, 15 customers, 15 vendors, 15 raw materials, 15 equipment, 15 purchases, 15 inventory losses.');
} finally {
  await sequelize.close();
}
