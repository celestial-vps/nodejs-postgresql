ALTER TABLE pos_sale_handoffs ADD COLUMN status varchar(12) NOT NULL DEFAULT 'accepted'
  CHECK (status IN ('pending','accepted','rejected'));
ALTER TABLE pos_sale_handoffs ADD COLUMN decided_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE pos_sale_handoffs ADD COLUMN decided_at timestamptz;
ALTER TABLE pos_sale_handoffs ADD COLUMN decision_note varchar(500);
CREATE UNIQUE INDEX pos_sale_handoffs_pending_sale_idx ON pos_sale_handoffs (sale_id) WHERE status='pending';
CREATE INDEX pos_sale_handoffs_pending_target_idx ON pos_sale_handoffs (to_shift_id,transferred_at) WHERE status='pending';
