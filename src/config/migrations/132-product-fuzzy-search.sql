CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops) WHERE active=true;
CREATE INDEX IF NOT EXISTS products_sku_trgm_idx ON products USING gin (sku gin_trgm_ops) WHERE active=true;
CREATE INDEX IF NOT EXISTS products_category_trgm_idx ON products USING gin (category gin_trgm_ops) WHERE active=true AND category IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_barcode_trgm_idx ON products USING gin (barcode gin_trgm_ops) WHERE active=true AND barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_barcode_aliases_trgm_idx ON product_barcode_aliases USING gin (barcode gin_trgm_ops) WHERE active=true;
