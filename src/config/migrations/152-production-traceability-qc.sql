ALTER TABLE production_runs
  ADD COLUMN output_event_id uuid REFERENCES inventory_events(id) ON DELETE SET NULL,
  ADD COLUMN output_lot_id uuid REFERENCES inventory_lots(id) ON DELETE SET NULL,
  ADD COLUMN qc_status varchar(12) NOT NULL DEFAULT 'pending' CHECK (qc_status IN ('pending', 'passed', 'rejected')),
  ADD COLUMN qc_note varchar(500),
  ADD COLUMN qc_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN qc_at timestamptz;

ALTER TABLE production_material_lines
  ADD COLUMN source_event_id uuid REFERENCES inventory_events(id) ON DELETE SET NULL,
  ADD COLUMN source_lots jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(source_lots) = 'array');

CREATE INDEX production_runs_qc_idx ON production_runs(qc_status, created_at DESC);
