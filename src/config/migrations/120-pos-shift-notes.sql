CREATE TABLE pos_shift_notes (
  id uuid PRIMARY KEY,
  cashier_shift_id uuid NOT NULL REFERENCES cashier_shifts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  note varchar(1000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pos_shift_notes_shift_created_idx
  ON pos_shift_notes (cashier_shift_id, created_at DESC);
