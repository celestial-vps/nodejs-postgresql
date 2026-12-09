CREATE TABLE customer_order_schedules (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  frequency varchar(8) NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  interval_count integer NOT NULL CHECK (interval_count BETWEEN 1 AND 12),
  anchor_day smallint NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 100),
  active boolean NOT NULL DEFAULT true,
  next_run_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_order_schedules_due_idx
  ON customer_order_schedules (next_run_at, id)
  WHERE active;
