import { QueryTypes } from 'sequelize';
import { sequelize } from '../src/config/database.js';
import { ProductCategory } from '../src/config/models.js';

const MAX_PRODUCTS = 1_000_000;
const DEFAULT_BATCH_SIZE = 5_000;

function readIntegerOption(name, fallback, max) {
  const argument = process.argv.find((value) => value.startsWith(`--${name}=`));
  const raw = argument?.slice(name.length + 3) ?? process.env[`SEED_PRODUCTS_${name.toUpperCase().replaceAll('-', '_')}`];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`--${name} harus berupa bilangan bulat antara 1 dan ${max}.`);
  }
  return value;
}

function readPrefix() {
  const argument = process.argv.find((value) => value.startsWith('--prefix='));
  const prefix = (argument?.slice('--prefix='.length) ?? process.env.SEED_PRODUCTS_PREFIX ?? 'BULK-SEED')
    .trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,30}$/.test(prefix)) {
    throw new Error('--prefix hanya boleh berisi huruf, angka, dan tanda hubung (2-30 karakter).');
  }
  return prefix;
}

async function ensureCategories() {
  const categoryNames = ['Seed Elektronik', 'Seed Rumah Tangga', 'Seed Makanan', 'Seed Minuman', 'Seed Fashion',
    'Seed Kesehatan', 'Seed Kecantikan', 'Seed Otomotif', 'Seed Alat Tulis', 'Seed Perlengkapan'];
  const categories = [];
  for (const name of categoryNames) {
    const [category] = await ProductCategory.findOrCreate({
      where: { name },
      defaults: { name, description: 'Kategori data produk seed', active: true },
    });
    categories.push(category.id);
  }
  return { ids: categories, names: categoryNames };
}

async function seedProducts({ count, batchSize, prefix }) {
  const { ids: categoryIds, names: categoryNames } = await ensureCategories();
  let inserted = 0;
  for (let first = 1; first <= count; first += batchSize) {
    const last = Math.min(first + batchSize - 1, count);
    const [result] = await sequelize.query(`
      WITH generated AS (
        SELECT gs.n, ((gs.n - 1) % cardinality(ARRAY[:categoryIds]::uuid[])) + 1 AS category_no
        FROM generate_series(:first, :last) AS gs(n)
      ), inserted AS (
      INSERT INTO products (
        id, name, sku, category, category_id, brand, description,
        sale_price, cost_price, stock, min_stock, unit, active, created_at, updated_at
      )
      SELECT
        gen_random_uuid(),
        'Produk ' || :prefix || ' ' || lpad(n::text, 7, '0'),
        :prefix || '-' || lpad(n::text, 7, '0'),
        (ARRAY[:categoryNames]::text[])[category_no],
        (ARRAY[:categoryIds]::uuid[])[category_no],
        'Merek Seed ' || ((n % 50) + 1)::text,
        'Produk demonstrasi untuk pengujian kapasitas katalog.',
        (1000 + (n % 999000))::numeric(10,2),
        (500 + (n % 499500))::numeric(10,2),
        0,
        5,
        'pcs', true, now(), now()
      FROM generated
      ON CONFLICT (sku) DO NOTHING
      RETURNING 1
      ) SELECT count(*)::integer AS inserted_count FROM inserted`, {
      replacements: { prefix, categoryIds, categoryNames, first, last },
      type: QueryTypes.SELECT,
    });
    const insertedInBatch = Number(result.inserted_count);
    inserted += insertedInBatch;
    console.info(`Diproses ${last.toLocaleString('id-ID')}/${count.toLocaleString('id-ID')} · baru ${insertedInBatch.toLocaleString('id-ID')} produk.`);
  }
  const [result] = await sequelize.query(
    'SELECT count(*)::integer AS count FROM products WHERE sku LIKE :pattern',
    { replacements: { pattern: `${prefix}-%` }, type: QueryTypes.SELECT },
  );
  console.info(`Seed selesai. Produk dengan prefix ${prefix}: ${Number(result.count).toLocaleString('id-ID')} (ditambahkan sesi ini: ${inserted.toLocaleString('id-ID')}).`);
}

const count = readIntegerOption('count', 10_000, MAX_PRODUCTS);
const batchSize = readIntegerOption('batch-size', DEFAULT_BATCH_SIZE, 50_000);
const prefix = readPrefix();

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCT_SEED_PRODUCTION !== 'true') {
  throw new Error('Seeder produk diblokir di production. Set ALLOW_PRODUCT_SEED_PRODUCTION=true hanya jika memang diperlukan.');
}

try {
  await seedProducts({ count, batchSize, prefix });
} finally {
  await sequelize.close();
}
