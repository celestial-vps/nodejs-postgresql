-- 001-initial declared inline column CHECKs on sales, which PostgreSQL named sales_check1..3.
-- They predate online/on-account orders, tips, and shipping, so they reject valid sales:
--   total = subtotal - discount_amount + tax_amount   (ignores tip/shipping; sales_total_check covers it)
--   amount_paid >= total                             (unpaid online and on-account orders start at 0)
--   change_due = amount_paid - total                 (negative for unpaid orders; the app stores 0)
-- Drop them by definition, since the generated names are not guaranteed, and add explicit replacements.
DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'sales'::regclass AND contype = 'c'
  LOOP
    IF constraint_row.definition IN (
      'CHECK ((total = ((subtotal - discount_amount) + tax_amount)))',
      'CHECK ((amount_paid >= total))',
      'CHECK ((change_due = (amount_paid - total)))'
    ) THEN
      EXECUTE format('ALTER TABLE sales DROP CONSTRAINT %I', constraint_row.conname);
    END IF;
  END LOOP;
END $$;

ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_amount_paid_check;
ALTER TABLE sales ADD CONSTRAINT sales_amount_paid_check CHECK (amount_paid >= 0);
ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_change_due_check;
ALTER TABLE sales ADD CONSTRAINT sales_change_due_check CHECK (change_due = GREATEST(amount_paid - total, 0));
