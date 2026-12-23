CREATE TABLE competitor_price_observations (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL,
  competitor_name varchar(160) NOT NULL,
  competitor_price numeric(14,2) NOT NULL CHECK (competitor_price >= 0),
  observed_on date NOT NULL DEFAULT CURRENT_DATE,
  source varchar(300),
  notes varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX competitor_price_product_date_idx ON competitor_price_observations(product_id, observed_on DESC);
