CREATE TYPE enum_users_role AS ENUM ('admin', 'kasir');
CREATE TYPE enum_sales_discount_type AS ENUM ('percent', 'amount');
CREATE TYPE enum_sales_status AS ENUM ('waiting', 'done', 'failed');

CREATE TABLE users (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  email varchar(254) NOT NULL UNIQUE,
  password_hash varchar(100) NOT NULL,
  role enum_users_role NOT NULL DEFAULT 'kasir',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  sku varchar(80) NOT NULL UNIQUE,
  category varchar(100) NOT NULL,
  sale_price numeric(10,2) NOT NULL CHECK (sale_price >= 0),
  cost_price numeric(10,2) NOT NULL CHECK (cost_price >= 0),
  stock integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
  unit varchar(30) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_name_idx ON products (name);

CREATE TABLE sales (
  id uuid PRIMARY KEY,
  idempotency_key varchar(120) UNIQUE,
  request_hash varchar(64),
  user_id uuid NOT NULL REFERENCES users(id),
  subtotal numeric(10,2) NOT NULL CHECK (subtotal >= 0),
  discount_type enum_sales_discount_type NOT NULL,
  discount_value numeric(10,2) NOT NULL CHECK (discount_value >= 0),
  discount_amount numeric(10,2) NOT NULL CHECK (discount_amount >= 0 AND discount_amount <= subtotal),
  tax_rate numeric(5,2) NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_amount numeric(10,2) NOT NULL CHECK (tax_amount >= 0),
  total numeric(10,2) NOT NULL CHECK (total = subtotal - discount_amount + tax_amount),
  amount_paid numeric(10,2) NOT NULL CHECK (amount_paid >= total),
  change_due numeric(10,2) NOT NULL CHECK (change_due = amount_paid - total),
  status enum_sales_status NOT NULL DEFAULT 'waiting',
  failure_reason varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sales_status_created_at_idx ON sales (status, created_at);

CREATE TABLE sale_items (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  product_name varchar(160) NOT NULL,
  sku varchar(80) NOT NULL,
  unit_price numeric(10,2) NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  line_total numeric(10,2) NOT NULL CHECK (line_total = unit_price * quantity),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_items_sale_id_idx ON sale_items (sale_id);

CREATE TABLE outbox_events (
  id uuid PRIMARY KEY,
  aggregate_id uuid NOT NULL,
  event_type varchar(100) NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_events_pending_idx ON outbox_events (next_attempt_at) WHERE published_at IS NULL;

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  user_name varchar(120) NOT NULL,
  message varchar(2000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
