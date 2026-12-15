import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { InventoryLocation, InventorySetting, InventoryWarehouse, Product, ProductUnitConversion, ProductVariant, UnitConversion, UnitOfMeasure } from '../src/config/models.js';
import { sequelize } from '../src/config/database.js';
import { inventoryService } from '../src/services/inventory-service.js';

const definitions = [
  {
    parentSku: 'DEMO-UNIT-MASS', variantSku: 'DEMO-UNIT-SUGAR-G',
    parentName: 'Bahan Pokok', name: 'Gula Pasir', category: 'Bahan Pokok', unit: 'g', extraUnits: [],
    salePrice: '20.00', costPrice: '14.00', stock: 10000,
  },
  {
    parentSku: 'DEMO-UNIT-VOLUME', variantSku: 'DEMO-UNIT-SYRUP-ML',
    parentName: 'Minuman', name: 'Sirup Cocopandan 500 ml', category: 'Minuman', unit: 'ml', extraUnits: [{ unitName: 'Botol', baseQuantity: 500 }],
    salePrice: '12.00', costPrice: '8.00', stock: 10000,
  },
  {
    parentSku: 'DEMO-UNIT-LENGTH', variantSku: 'DEMO-UNIT-CLOTH-CM',
    parentName: 'Kain', name: 'Kain Katun Polos', category: 'Tekstil', unit: 'cm', extraUnits: [{ unitName: 'Roll', baseQuantity: 1000 }],
    salePrice: '150.00', costPrice: '100.00', stock: 10000,
  },
];

async function getDefaultStorageLocation() {
  const setting = await InventorySetting.findByPk('default');
  if (!setting) throw new Error('Gudang inventory default belum dikonfigurasi.');
  const warehouse = await InventoryWarehouse.findByPk(setting.defaultWarehouseId);
  if (!warehouse?.active) throw new Error('Gudang inventory default tidak aktif.');
  const location = await InventoryLocation.findOne({
    where: { warehouseId: warehouse.id, active: true, locationType: 'storage' },
    order: [['code', 'ASC']],
  });
  if (!location) throw new Error('Lokasi storage aktif pada gudang default tidak ditemukan.');
  return { warehouse, location };
}

async function seed() {
  for (const definition of definitions) {
    const baseUnit = await UnitOfMeasure.findOne({ where: { code: definition.unit, active: true } });
    if (!baseUnit) throw new Error(`Master satuan ${definition.unit} belum tersedia atau tidak aktif.`);
    const requiredConversion = await UnitConversion.findOne({ where: { toUnitId: baseUnit.id } });
    if (!requiredConversion) throw new Error(`Konversi master menuju ${definition.unit} belum tersedia.`);

    let parent = await Product.findOne({ where: { sku: definition.parentSku } });
    if (!parent) {
      parent = await Product.create({
        id: randomUUID(), name: definition.parentName, sku: definition.parentSku,
        category: definition.category, categoryId: null, salePrice: definition.salePrice,
        costPrice: definition.costPrice, stock: 0, minStock: 1, unit: definition.unit,
        active: true, parentProductId: null, variantAttributes: {},
      });
    } else {
      await parent.update({ name: definition.parentName, category: definition.category, unit: definition.unit, active: true });
    }

    let product = await Product.findOne({ where: { sku: definition.variantSku } });
    if (!product) {
      product = await Product.create({
        id: randomUUID(), name: definition.name, sku: definition.variantSku,
        category: definition.category, categoryId: null, salePrice: definition.salePrice,
        costPrice: definition.costPrice, stock: 0, minStock: 1, unit: definition.unit,
        active: true, parentProductId: parent.id, variantAttributes: { ukuran: 'Demo' },
      });
    } else {
      await product.update({ name: definition.name, category: definition.category, unit: definition.unit, salePrice: definition.salePrice, costPrice: definition.costPrice, active: true });
    }
    if (!product.active || product.parentProductId !== parent.id || product.unit !== definition.unit) {
      throw new Error(`Data seed ${definition.variantSku} sudah ada dengan konfigurasi berbeda; stok tidak ditambah.`);
    }
    await ProductVariant.findOrCreate({
      where: { variantProductId: product.id },
      defaults: { id: randomUUID(), productId: parent.id, variantProductId: product.id, attributes: product.variantAttributes ?? {} },
    });
    for (const conversion of definition.extraUnits) {
      const [row, created] = await ProductUnitConversion.findOrCreate({
        where: { productId: product.id, unitName: conversion.unitName },
        defaults: { id: randomUUID(), baseQuantity: conversion.baseQuantity, active: true },
      });
      if (!created) await row.update({ baseQuantity: conversion.baseQuantity, active: true });
    }

    const existingMovement = await sequelize.query(
      'SELECT 1 FROM inventory_movements WHERE item_type = :itemType AND product_id = :productId LIMIT 1',
      { replacements: { itemType: 'product', productId: product.id }, type: QueryTypes.SELECT },
    );
    if (existingMovement.length) continue;
    if (Number(product.stock) !== 0) throw new Error(`Stok legacy ${definition.variantSku} bukan nol tetapi belum ada movement; periksa sebelum menambah stok.`);
    const { location } = await getDefaultStorageLocation();
    await sequelize.transaction((transaction) => inventoryService.receive({
      locationId: location.id,
      reference: `SEED-UNIT-SALES-${definition.variantSku}`,
      notes: 'Stok demo untuk penjualan dengan satuan produk berbeda.',
      lines: [{ itemType: 'product', itemId: product.id, quantity: definition.stock, unitCost: Number(definition.costPrice) }],
    }, null, transaction));
  }
  console.info('Seed selesai: contoh varian g, ml, dan cm tersedia di Sales dengan opsi satuan master.');
}

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCT_SEED_PRODUCTION !== 'true') {
  throw new Error('Seed produk demo diblokir di production.');
}

try {
  await sequelize.authenticate();
  await seed();
} finally {
  await sequelize.close();
}
