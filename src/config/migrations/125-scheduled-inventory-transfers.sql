ALTER TABLE inventory_transfer_orders
  ADD COLUMN IF NOT EXISTS scheduled_dispatch_at timestamptz;

CREATE INDEX IF NOT EXISTS inventory_transfer_orders_scheduled_dispatch_idx
  ON inventory_transfer_orders (scheduled_dispatch_at)
  WHERE status = 'approved' AND scheduled_dispatch_at IS NOT NULL;
