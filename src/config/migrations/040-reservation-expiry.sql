ALTER TABLE inventory_reservations
  DROP CONSTRAINT IF EXISTS inventory_reservations_status_check;
ALTER TABLE inventory_reservations
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN expired_at timestamptz,
  ADD CONSTRAINT inventory_reservations_status_check
    CHECK (status IN ('reserved', 'backordered', 'released', 'expired', 'checkout', 'fulfilled'));

CREATE INDEX inventory_reservations_expiry_idx
  ON inventory_reservations (status, expires_at, created_at)
  WHERE status IN ('reserved', 'backordered');
