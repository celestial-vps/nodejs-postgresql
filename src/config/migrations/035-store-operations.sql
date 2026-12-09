CREATE TABLE store_close_checklists (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  period_type varchar(10) NOT NULL CHECK (period_type IN ('day', 'month')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  checks jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed')),
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_start <= period_end),
  UNIQUE (warehouse_id, period_type, period_start)
);

CREATE INDEX store_close_checklists_period_idx
  ON store_close_checklists (period_type, period_start, period_end, status);

CREATE TABLE store_branch_tasks (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  title varchar(160) NOT NULL,
  description text,
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  due_at timestamptz,
  status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed')),
  completion_note text,
  evidence_url varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_branch_tasks_warehouse_status_idx
  ON store_branch_tasks (warehouse_id, status, due_at);

CREATE TABLE store_incidents (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  category varchar(24) NOT NULL CHECK (category IN ('loss', 'damage', 'customer', 'safety', 'equipment', 'security', 'other')),
  severity varchar(12) NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title varchar(160) NOT NULL,
  description text NOT NULL,
  occurred_at timestamptz NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  resolution_note text,
  evidence_url varchar(1000),
  reported_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_incidents_warehouse_status_idx
  ON store_incidents (warehouse_id, status, occurred_at DESC);

CREATE TABLE equipment_maintenance_logs (
  id uuid PRIMARY KEY,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  service_date date NOT NULL,
  next_service_date date,
  maintenance_type varchar(16) NOT NULL CHECK (maintenance_type IN ('scheduled', 'repair', 'inspection')),
  service_provider varchar(160),
  cost numeric(12, 2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX equipment_maintenance_logs_equipment_idx
  ON equipment_maintenance_logs (equipment_id, service_date DESC);

CREATE TABLE store_waste_entries (
  id uuid PRIMARY KEY,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  category varchar(16) NOT NULL CHECK (category IN ('damaged', 'expired', 'packaging', 'other')),
  item_name varchar(160) NOT NULL,
  quantity numeric(14, 3) NOT NULL CHECK (quantity > 0),
  unit varchar(30) NOT NULL,
  estimated_cost numeric(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  occurred_at date NOT NULL,
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX store_waste_entries_warehouse_date_idx
  ON store_waste_entries (warehouse_id, occurred_at DESC);
