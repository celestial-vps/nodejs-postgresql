ALTER TABLE pos_promotions
  DROP CONSTRAINT IF EXISTS pos_promotions_promotion_type_check;

ALTER TABLE pos_promotions
  ADD CONSTRAINT pos_promotions_promotion_type_check
    CHECK (promotion_type IN ('percent', 'amount', 'fixed_price', 'bundle_amount')),
  ADD COLUMN bundle_items jsonb,
  ADD CONSTRAINT pos_promotions_bundle_items_check
    CHECK (
      (promotion_type = 'bundle_amount' AND bundle_items IS NOT NULL AND
        CASE WHEN jsonb_typeof(bundle_items) = 'array' THEN jsonb_array_length(bundle_items) > 0 ELSE false END)
      OR (promotion_type <> 'bundle_amount' AND bundle_items IS NULL)
    );
