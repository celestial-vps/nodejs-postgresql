CREATE TABLE IF NOT EXISTS marketplace_sku_mappings (
  id uuid PRIMARY KEY,
  channel varchar(24) NOT NULL CHECK (channel IN ('tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','google_merchant','whatsapp')),
  store_key varchar(120) NOT NULL DEFAULT 'default',
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  external_sku varchar(160) NOT NULL,
  external_variant_id varchar(160),
  price_mode varchar(12) NOT NULL DEFAULT 'product' CHECK (price_mode IN ('product','markup','fixed')),
  price_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (price_value >= 0),
  commission_percent numeric(7,4) NOT NULL DEFAULT 0 CHECK (commission_percent BETWEEN 0 AND 99.9999),
  safety_stock numeric(14,3) NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
  active boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, store_key, external_sku),
  UNIQUE (channel, store_key, product_id, external_variant_id)
);
CREATE INDEX IF NOT EXISTS marketplace_sku_mappings_product_idx ON marketplace_sku_mappings (product_id, channel) WHERE active;

CREATE TABLE IF NOT EXISTS marketplace_imported_orders (
  id uuid PRIMARY KEY,
  channel varchar(24) NOT NULL CHECK (channel IN ('tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','whatsapp')),
  store_key varchar(120) NOT NULL DEFAULT 'default',
  external_order_id varchar(180) NOT NULL,
  external_status varchar(40) NOT NULL DEFAULT 'pending',
  order_created_at timestamptz,
  buyer_phone_hash char(64),
  currency char(3) NOT NULL DEFAULT 'IDR',
  order_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (order_total >= 0),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  suspected_duplicate_of uuid REFERENCES marketplace_imported_orders(id) ON DELETE SET NULL,
  duplicate_reviewed_at timestamptz,
  local_sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  import_source varchar(12) NOT NULL DEFAULT 'api' CHECK (import_source IN ('api','csv','social')),
  imported_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, store_key, external_order_id)
);
CREATE INDEX IF NOT EXISTS marketplace_imported_orders_review_idx ON marketplace_imported_orders (imported_at DESC) WHERE duplicate_reviewed_at IS NULL;
CREATE INDEX IF NOT EXISTS marketplace_imported_orders_buyer_match_idx ON marketplace_imported_orders (buyer_phone_hash, order_total, order_created_at) WHERE buyer_phone_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS marketplace_sync_jobs (
  id uuid PRIMARY KEY,
  channel varchar(24) NOT NULL,
  store_key varchar(120) NOT NULL DEFAULT 'default',
  cursor_value text,
  status varchar(12) NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','running','failed')),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  last_error varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, store_key)
);
CREATE INDEX IF NOT EXISTS marketplace_sync_jobs_due_idx ON marketplace_sync_jobs (next_run_at) WHERE status <> 'running';
