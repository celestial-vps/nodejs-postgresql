ALTER TABLE purchase_order_receipts
  ADD COLUMN evidence_urls jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE purchase_order_receipts
  ADD CONSTRAINT purchase_order_receipts_evidence_urls_array
  CHECK (jsonb_typeof(evidence_urls) = 'array' AND jsonb_array_length(evidence_urls) <= 10);
