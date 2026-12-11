CREATE INDEX IF NOT EXISTS products_active_name_id_idx
  ON products (name, id)
  WHERE active = true;

DROP INDEX IF EXISTS products_active_name_idx;
