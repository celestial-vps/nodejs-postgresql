ALTER TABLE accounting_open_item_payments
  DROP CONSTRAINT IF EXISTS accounting_open_item_payments_payment_method_check;

ALTER TABLE accounting_open_item_payments
  ADD CONSTRAINT accounting_open_item_payments_payment_method_check
  CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'qris', 'edc'));
