CREATE TABLE marketplace_payout_imports (
  id uuid PRIMARY KEY,
  channel varchar(24) NOT NULL,
  store_key varchar(120) NOT NULL DEFAULT 'default',
  source_name varchar(180) NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  matched_count integer NOT NULL DEFAULT 0,
  variance_count integer NOT NULL DEFAULT 0,
  unmatched_count integer NOT NULL DEFAULT 0,
  imported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE marketplace_payout_rows (
  id uuid PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES marketplace_payout_imports(id) ON DELETE CASCADE,
  channel varchar(24) NOT NULL,
  store_key varchar(120) NOT NULL DEFAULT 'default',
  provider_payout_id varchar(180) NOT NULL,
  external_order_id varchar(180) NOT NULL,
  local_sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  gross_amount numeric(14,2) NOT NULL CHECK (gross_amount >= 0),
  commission_amount numeric(14,2) NOT NULL DEFAULT 0,
  shipping_amount numeric(14,2) NOT NULL DEFAULT 0,
  other_fee_amount numeric(14,2) NOT NULL DEFAULT 0,
  net_amount numeric(14,2) NOT NULL,
  currency char(3) NOT NULL DEFAULT 'IDR',
  settled_at timestamptz,
  match_status varchar(16) NOT NULL CHECK (match_status IN ('matched','variance','unmatched')),
  expected_amount numeric(14,2),
  variance_amount numeric(14,2),
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(channel,store_key,provider_payout_id,external_order_id)
);
CREATE INDEX marketplace_payout_rows_review_idx ON marketplace_payout_rows (match_status,created_at DESC);
