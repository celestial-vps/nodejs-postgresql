import { QueryTypes } from 'sequelize';
import { sequelize } from '../src/config/database.js';
import { ProductCategory } from '../src/config/models.js';
import { productCategoryNames } from './realistic-demo-data.js';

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
  const categoryNames = productCategoryNames;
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
  let processed = 0;
  for (let first = 1; first <= count; first += batchSize) {
    const last = Math.min(first + batchSize - 1, count);
    const replacements = { prefix, categoryIds, categoryNames, first, last };
    const [parentResult] = await sequelize.query(`
      WITH generated AS (
        SELECT gs.n, ((gs.n - 1) % cardinality(ARRAY[:categoryIds]::uuid[])) + 1 AS category_no
        FROM generate_series(:first, :last) AS gs(n)
        WHERE (gs.n - 1) % 5 = 0
      ), seeded AS (
        INSERT INTO products (
          id, name, sku, category, category_id, brand, description,
          sale_price, cost_price, stock, min_stock, unit, active, parent_product_id, variant_attributes, created_at, updated_at
        )
        SELECT gen_random_uuid(),
          'Produk ' || :prefix || ' ' || lpad(n::text, 7, '0'),
          :prefix || '-' || lpad(n::text, 7, '0'),
          (ARRAY[:categoryNames]::text[])[category_no], (ARRAY[:categoryIds]::uuid[])[category_no],
          'Merek Seed ' || ((n % 50) + 1)::text,
          'Produk induk demonstrasi untuk pengujian kapasitas katalog.',
          (1000 + (n % 999000))::numeric(10,2), (500 + (n % 499500))::numeric(10,2),
          0, 5, 'pcs', true, NULL, '{}'::jsonb, now(), now()
        FROM generated
        ON CONFLICT (sku) DO UPDATE SET
          parent_product_id = NULL, variant_attributes = '{}'::jsonb,
          name = EXCLUDED.name, category = EXCLUDED.category, category_id = EXCLUDED.category_id,
          updated_at = now()
        RETURNING 1
      ) SELECT count(*)::integer AS processed_count FROM seeded`, {
      replacements,
      type: QueryTypes.SELECT,
    });
    const [variantResult] = await sequelize.query(`
      WITH generated AS (
        SELECT gs.n, gs.n - ((gs.n - 1) % 5) AS parent_n,
          ((gs.n - 1) % 5) AS variant_no
        FROM generate_series(:first, :last) AS gs(n)
        WHERE (gs.n - 1) % 5 <> 0
      ), seeded AS (
        INSERT INTO products (
          id, name, sku, category, category_id, brand, description,
          sale_price, cost_price, stock, min_stock, unit, active, parent_product_id, variant_attributes, created_at, updated_at
        )
        SELECT gen_random_uuid(), parent.name || ' - Varian ' || variant_no::text,
          :prefix || '-' || lpad(generated.n::text, 7, '0'), parent.category, parent.category_id,
          parent.brand, parent.description, (1000 + (generated.n % 999000))::numeric(10,2),
          (500 + (generated.n % 499500))::numeric(10,2), 0, 5, parent.unit, true,
          parent.id, jsonb_build_object('pilihan', 'Varian ' || variant_no::text), now(), now()
        FROM generated
        JOIN products parent ON parent.sku = :prefix || '-' || lpad(generated.parent_n::text, 7, '0')
        ON CONFLICT (sku) DO UPDATE SET
          parent_product_id = EXCLUDED.parent_product_id,
          variant_attributes = EXCLUDED.variant_attributes,
          name = EXCLUDED.name, category = EXCLUDED.category, category_id = EXCLUDED.category_id,
          updated_at = now()
        RETURNING 1
      ) SELECT count(*)::integer AS processed_count FROM seeded`, {
      replacements,
      type: QueryTypes.SELECT,
    });
    await sequelize.query(`
      DELETE FROM product_variants pv
      USING products variant
      WHERE pv.variant_product_id = variant.id
        AND variant.sku >= :startSku
        AND variant.sku < :endSku
        AND variant.parent_product_id IS NULL`, {
      replacements: { startSku: `${prefix}-`, endSku: `${prefix}.` },
    });
    await sequelize.query(`
      INSERT INTO product_variants (id, product_id, variant_product_id, attributes, created_at, updated_at)
      SELECT gen_random_uuid(), parent_product_id, id, variant_attributes, now(), now()
      FROM products
      WHERE sku >= :startSku AND sku < :endSku AND parent_product_id IS NOT NULL
      ON CONFLICT (variant_product_id) DO UPDATE SET
        product_id = EXCLUDED.product_id,
        attributes = EXCLUDED.attributes,
        updated_at = now()`, {
      replacements: { startSku: `${prefix}-`, endSku: `${prefix}.` },
    });
    const processedInBatch = Number(parentResult.processed_count) + Number(variantResult.processed_count);
    processed += processedInBatch;
    console.info(`Diproses ${last.toLocaleString('id-ID')}/${count.toLocaleString('id-ID')} entri (${processedInBatch.toLocaleString('id-ID')} produk/varian).`);
  }
  const [result] = await sequelize.query(
    `SELECT count(*)::integer AS count,
      count(*) FILTER (WHERE parent_product_id IS NULL)::integer AS product_count,
      count(*) FILTER (WHERE parent_product_id IS NOT NULL)::integer AS variant_count
     FROM products WHERE sku LIKE :pattern`,
    { replacements: { pattern: `${prefix}-%` }, type: QueryTypes.SELECT },
  );
  console.info(`Seed selesai. ${prefix}: ${Number(result.product_count).toLocaleString('id-ID')} produk induk dan ${Number(result.variant_count).toLocaleString('id-ID')} varian (${Number(result.count).toLocaleString('id-ID')} total). Entri diproses: ${processed.toLocaleString('id-ID')}.`);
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
