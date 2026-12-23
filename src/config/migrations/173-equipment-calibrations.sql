CREATE TABLE equipment_calibrations (
  id uuid PRIMARY KEY,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  certificate_number varchar(120) NOT NULL,
  provider varchar(160) NOT NULL,
  calibrated_on date NOT NULL,
  expires_on date NOT NULL,
  result varchar(16) NOT NULL CHECK (result IN ('passed','conditional','failed')),
  document_reference varchar(500),
  notes varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_on >= calibrated_on)
);
CREATE INDEX equipment_calibrations_expiry_idx ON equipment_calibrations(expires_on);
CREATE INDEX equipment_calibrations_equipment_idx ON equipment_calibrations(equipment_id,calibrated_on DESC);
