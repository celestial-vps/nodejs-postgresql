CREATE TABLE pos_sale_handoffs (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  from_shift_id uuid REFERENCES cashier_shifts(id) ON DELETE SET NULL,
  to_shift_id uuid NOT NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT,
  transferred_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL,
  transferred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_sale_handoffs_sale_history_idx ON pos_sale_handoffs (sale_id, transferred_at DESC);

CREATE TABLE pos_sale_internal_notes (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  note varchar(2000) NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_sale_internal_notes_history_idx ON pos_sale_internal_notes (sale_id, created_at, id);
