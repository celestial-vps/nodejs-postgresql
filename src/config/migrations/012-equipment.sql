CREATE TABLE IF NOT EXISTS equipment (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  category varchar(100) NOT NULL,
  serial_number varchar(120),
  purchase_date date,
  purchase_cost numeric(10,2) NOT NULL CHECK (purchase_cost >= 0),
  location varchar(160),
  status varchar(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'maintenance', 'disposed')),
  notes text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS equipment_active_status_idx
  ON equipment (active, status);
