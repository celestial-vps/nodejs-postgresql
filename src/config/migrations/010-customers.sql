CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  phone varchar(30),
  email varchar(254),
  address varchar(500),
  notes text,
  salesman_id uuid NOT NULL REFERENCES users(id),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customers_salesman_active_idx
  ON customers (salesman_id, active);

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id);

CREATE INDEX IF NOT EXISTS sales_customer_id_idx ON sales (customer_id);
