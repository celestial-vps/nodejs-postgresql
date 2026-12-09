CREATE TABLE customer_order_drafts (
  id uuid PRIMARY KEY,
  schedule_id uuid NOT NULL REFERENCES customer_order_schedules(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 100),
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, scheduled_for)
);

CREATE INDEX customer_order_drafts_customer_idx
  ON customer_order_drafts (customer_id, status, created_at DESC);
