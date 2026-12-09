ALTER TABLE sales
  ADD COLUMN gift_receipt boolean NOT NULL DEFAULT false,
  ADD COLUMN business_invoice jsonb;

ALTER TABLE sale_items
  ADD COLUMN item_note varchar(500);
