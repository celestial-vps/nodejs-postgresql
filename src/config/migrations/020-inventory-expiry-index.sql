CREATE INDEX inventory_lots_expiry_onhand_idx
  ON inventory_lots (expiry_date)
  WHERE on_hand > 0 AND expiry_date IS NOT NULL;
