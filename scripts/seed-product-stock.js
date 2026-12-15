import { QueryTypes } from 'sequelize';
import { sequelize } from '../src/config/database.js';
import {
  InventoryLocation,
  InventorySetting,
  InventoryWarehouse,
} from '../src/config/models.js';
import { inventoryService } from '../src/services/inventory-service.js';

const MAX_QUANTITY = 1_000_000;
const MAX_BATCH_SIZE = 2_000;

function readIntegerOption(name, { required = false, fallback, max }) {
  const argument = process.argv.find((value) => value.startsWith(`--${name}=`));
  const raw = argument?.slice(name.length + 3)
    ?? process.env[`SEED_PRODUCT_STOCK_${name.toUpperCase().replaceAll('-', '_')}`];
  if (raw === undefined) {
    if (required) throw new Error(`Opsi --${name} wajib diisi.`);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`--${name} harus berupa bilangan bulat antara 1 dan ${max}.`);
  }
  return value;
}

function readPrefix() {
  const argument = process.argv.find((value) => value.startsWith('--prefix='));
  const prefix = (argument?.slice('--prefix='.length)
    ?? process.env.SEED_PRODUCT_STOCK_PREFIX
    ?? 'BULK-SEED').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,30}$/.test(prefix)) {
    throw new Error('--prefix hanya boleh berisi huruf, angka, dan tanda hubung (2-30 karakter).');
  }
  return prefix;
}

async function getDefaultStorageLocation() {
  const setting = await InventorySetting.findByPk('default');
  if (!setting) throw new Error('Gudang default inventory belum dikonfigurasi.');
  const warehouse = await InventoryWarehouse.findByPk(setting.defaultWarehouseId);
  if (!warehouse?.active) throw new Error('Gudang default inventory tidak aktif.');
  const location = await InventoryLocation.findOne({
    where: { warehouseId: warehouse.id, active: true, locationType: 'storage' },
    order: [['code', 'ASC']],
  });
  if (!location) throw new Error('Lokasi storage aktif pada gudang default tidak ditemukan.');
  return { warehouse, location };
}

async function nextEligibleProducts({ prefix, afterSku, batchSize }) {
  const startSku = `${prefix}-`;
  const endSku = `${prefix}.`;
  return sequelize.query(`
    SELECT p.id, p.sku, p.cost_price AS "unitCost"
    FROM products p
    WHERE p.active = true
      AND p.stock = 0
      AND p.tracking_mode = 'none'
      AND p.sku >= :startSku
      AND p.sku < :endSku
      AND NOT EXISTS (
        SELECT 1 FROM products child WHERE child.parent_product_id = p.id
      )
      AND (:afterSku IS NULL OR p.sku > :afterSku)
      AND NOT EXISTS (
        SELECT 1
        FROM inventory_movements m
        WHERE m.item_type = 'product' AND m.product_id = p.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM purchase_order_lines pol
        JOIN purchase_orders po ON po.id = pol.purchase_order_id
        WHERE pol.product_id = p.id
          AND po.status IN ('ordered', 'partially_received')
          AND pol.received_quantity < pol.ordered_quantity
      )
    ORDER BY p.sku ASC
    LIMIT :batchSize`, {
    replacements: { startSku, endSku, afterSku, batchSize },
    type: QueryTypes.SELECT,
  });
}

async function seedProductStock({ prefix, quantity, batchSize }) {
  const { warehouse, location } = await getDefaultStorageLocation();
  let afterSku = null;
  let batchNumber = 0;
  let seededProducts = 0;

  while (true) {
    const rows = await nextEligibleProducts({ prefix, afterSku, batchSize });
    if (!rows.length) break;
    batchNumber += 1;
    const reference = `SEED-STOCK-${prefix}-${String(batchNumber).padStart(8, '0')}`;
    await sequelize.transaction(async (transaction) => inventoryService.receive({
      locationId: location.id,
      reference,
      notes: `Seed stok ${quantity} unit untuk katalog ${prefix}`,
      lines: rows.map((product) => ({
        itemType: 'product',
        itemId: product.id,
        quantity,
        unitCost: Number(product.unitCost),
      })),
    }, null, transaction));

    seededProducts += rows.length;
    afterSku = rows.at(-1).sku;
  console.info(`Stok diterapkan ke ${seededProducts.toLocaleString('id-ID')} produk/varian yang dapat dijual di ${warehouse.name}.`);
  }

  console.info(`Seed selesai: ${seededProducts.toLocaleString('id-ID')} produk diberi tambahan ${quantity} unit.`);
}

const prefix = readPrefix();
const quantity = readIntegerOption('quantity', { required: true, max: MAX_QUANTITY });
const batchSize = readIntegerOption('batch-size', { fallback: 250, max: MAX_BATCH_SIZE });

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCT_SEED_PRODUCTION !== 'true') {
  throw new Error('Seeder stok diblokir di production. Set ALLOW_PRODUCT_SEED_PRODUCTION=true hanya jika memang diperlukan.');
}

try {
  await seedProductStock({ prefix, quantity, batchSize });
} finally {
  await sequelize.close();
}
