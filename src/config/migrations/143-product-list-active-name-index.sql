CREATE INDEX IF NOT EXISTS products_active_name_idx
  ON products (name)
  WHERE active = true;
