-- Money columns created as numeric(10,2) cap at 99,999,999.99, which a single IDR invoice can exceed.
-- Widen to numeric(19,2). Scale stays 2 so API values keep their "123.45" format; raising precision with an
-- unchanged scale does not rewrite the table (CHECK constraints are re-validated by a scan).
ALTER TABLE sales
  ALTER COLUMN subtotal TYPE numeric(19,2),
  ALTER COLUMN discount_value TYPE numeric(19,2),
  ALTER COLUMN discount_amount TYPE numeric(19,2),
  ALTER COLUMN tax_amount TYPE numeric(19,2),
  ALTER COLUMN tip_amount TYPE numeric(19,2),
  ALTER COLUMN shipping_amount TYPE numeric(19,2),
  ALTER COLUMN total TYPE numeric(19,2),
  ALTER COLUMN amount_paid TYPE numeric(19,2),
  ALTER COLUMN change_due TYPE numeric(19,2);
ALTER TABLE sale_items
  ALTER COLUMN unit_price TYPE numeric(19,2),
  ALTER COLUMN cost_price TYPE numeric(19,2),
  ALTER COLUMN line_total TYPE numeric(19,2);
ALTER TABLE products
  ALTER COLUMN sale_price TYPE numeric(19,2),
  ALTER COLUMN cost_price TYPE numeric(19,2);
ALTER TABLE purchase_items ALTER COLUMN unit_cost TYPE numeric(19,2);
ALTER TABLE raw_materials ALTER COLUMN unit_cost TYPE numeric(19,2);
ALTER TABLE inventory_losses ALTER COLUMN unit_cost TYPE numeric(19,2);
ALTER TABLE equipment ALTER COLUMN purchase_cost TYPE numeric(19,2);
ALTER TABLE pos_price_rules ALTER COLUMN unit_price TYPE numeric(19,2);
ALTER TABLE pos_promotions ALTER COLUMN value TYPE numeric(19,2);
ALTER TABLE pos_business_policies ALTER COLUMN currency_per_point TYPE numeric(19,2);
ALTER TABLE crm_campaigns ALTER COLUMN offer_value TYPE numeric(19,2);
ALTER TABLE supplier_cost_change_requests
  ALTER COLUMN current_unit_cost TYPE numeric(19,2),
  ALTER COLUMN proposed_unit_cost TYPE numeric(19,2);
