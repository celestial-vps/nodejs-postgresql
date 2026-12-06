CREATE TABLE accounting_open_items (
  id uuid PRIMARY KEY,
  kind varchar(12) NOT NULL CHECK (kind IN ('receivable', 'payable')),
  customer_id uuid REFERENCES customers(id),
  vendor_id uuid REFERENCES vendors(id),
  reference varchar(120) NOT NULL,
  description varchar(300) NOT NULL,
  issue_date date NOT NULL,
  due_date date,
  total numeric(14,2) NOT NULL CHECK (total > 0),
  settled_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (settled_amount >= 0 AND settled_amount <= total),
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'paid')),
  source_type varchar(40),
  source_id uuid,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'receivable' AND customer_id IS NOT NULL AND vendor_id IS NULL) OR
    (kind = 'payable' AND vendor_id IS NOT NULL AND customer_id IS NULL)
  )
);
CREATE UNIQUE INDEX accounting_open_items_source_unique_idx
  ON accounting_open_items (source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;
CREATE INDEX accounting_open_items_status_due_idx ON accounting_open_items (kind, status, due_date);
CREATE UNIQUE INDEX accounting_opening_balance_date_unique_idx
  ON accounting_journals (entry_date)
  WHERE source_type = 'opening_balance';

CREATE TABLE accounting_open_item_payments (
  id uuid PRIMARY KEY,
  open_item_id uuid NOT NULL REFERENCES accounting_open_items(id),
  paid_at date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method varchar(30) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'card')),
  journal_id uuid NOT NULL REFERENCES accounting_journals(id),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounting_open_item_payments_item_idx ON accounting_open_item_payments (open_item_id, paid_at);

CREATE TABLE accounting_asset_schedules (
  id uuid PRIMARY KEY,
  equipment_id uuid NOT NULL UNIQUE REFERENCES equipment(id),
  residual_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (residual_value >= 0),
  useful_life_months integer NOT NULL CHECK (useful_life_months > 0),
  start_date date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounting_asset_depreciations (
  id uuid PRIMARY KEY,
  schedule_id uuid NOT NULL REFERENCES accounting_asset_schedules(id),
  period_date date NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  journal_id uuid NOT NULL REFERENCES accounting_journals(id),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, period_date)
);

UPDATE accounting_settings
SET mappings = mappings || '{"taxRate":"0","inventoryLossExpense":"6000","fixedAssets":"1500","accumulatedDepreciation":"1590"}'::jsonb
WHERE id = 'default';
