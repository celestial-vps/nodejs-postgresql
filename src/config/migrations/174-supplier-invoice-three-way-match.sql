ALTER TABLE supplier_invoice_captures
  ADD COLUMN purchase_order_id uuid REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  ADD COLUMN match_status varchar(16) NOT NULL DEFAULT 'unmatched'
    CHECK (match_status IN ('unmatched', 'matched', 'variance')),
  ADD COLUMN match_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN matched_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN matched_at timestamptz;

CREATE INDEX supplier_invoice_captures_match_idx
  ON supplier_invoice_captures(match_status, created_at DESC);
