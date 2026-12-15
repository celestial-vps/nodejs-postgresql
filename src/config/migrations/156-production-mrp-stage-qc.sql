CREATE TABLE production_stage_inspections (
  id uuid PRIMARY KEY,
  work_order_id uuid NOT NULL REFERENCES production_work_orders(id) ON DELETE CASCADE,
  stage_index integer NOT NULL CHECK (stage_index >= 0),
  stage_name varchar(160) NOT NULL,
  status varchar(12) NOT NULL CHECK (status IN ('passed', 'rejected')),
  measurements jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(measurements) = 'object'),
  note varchar(500),
  inspected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  inspected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, stage_index)
);
CREATE INDEX production_stage_inspections_order_idx ON production_stage_inspections(work_order_id, stage_index);
