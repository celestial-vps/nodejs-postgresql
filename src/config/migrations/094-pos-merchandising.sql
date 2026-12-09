CREATE TABLE pos_branch_product_status (
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'sellable'
    CHECK (status IN ('sellable', 'hold', 'clearance', 'discontinued')),
  markdown_price numeric(12,2),
  note varchar(500),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id),
  CHECK ((status = 'clearance' AND markdown_price IS NOT NULL AND markdown_price > 0)
      OR (status <> 'clearance' AND markdown_price IS NULL))
);
CREATE INDEX pos_branch_product_status_product_idx
  ON pos_branch_product_status (product_id, status);

CREATE TABLE pos_branch_product_status_history (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  previous_status varchar(20),
  new_status varchar(20) NOT NULL
    CHECK (new_status IN ('sellable', 'hold', 'clearance', 'discontinued')),
  markdown_price numeric(12,2),
  reason varchar(500) NOT NULL,
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_branch_product_status_history_idx
  ON pos_branch_product_status_history (branch_id, product_id, changed_at DESC);
CREATE FUNCTION prevent_pos_merchandising_history_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'POS merchandising history is immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER pos_branch_product_status_history_immutable
  BEFORE UPDATE OR DELETE ON pos_branch_product_status_history
  FOR EACH ROW EXECUTE FUNCTION prevent_pos_merchandising_history_mutation();

CREATE TABLE pos_quality_holds (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_id uuid REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  item_condition varchar(20) NOT NULL CHECK (item_condition IN ('damage', 'sample', 'display')),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  reason varchar(500) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cleared')),
  expires_at timestamptz,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_quality_holds_active_idx
  ON pos_quality_holds (branch_id, product_id, status, expires_at);

CREATE TABLE pos_display_stock (
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  stock_type varchar(16) NOT NULL DEFAULT 'display' CHECK (stock_type IN ('display', 'demo')),
  quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  note varchar(500),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id, stock_type)
);

CREATE TABLE pos_markdown_policies (
  branch_id uuid PRIMARY KEY REFERENCES store_branches(id) ON DELETE CASCADE,
  max_markdown_percent numeric(5,2) NOT NULL DEFAULT 30 CHECK (max_markdown_percent BETWEEN 0 AND 100),
  minimum_margin_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (minimum_margin_percent BETWEEN 0 AND 100),
  approval_threshold_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (approval_threshold_percent BETWEEN 0 AND 100),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pos_product_substitutes (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  substitute_product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  reason varchar(500) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (product_id <> substitute_product_id),
  UNIQUE (branch_id, product_id, substitute_product_id)
);
CREATE INDEX pos_product_substitutes_branch_product_idx
  ON pos_product_substitutes (branch_id, product_id, active);

CREATE TABLE pos_shelf_layouts (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  name varchar(120) NOT NULL,
  zone varchar(120) NOT NULL,
  placements jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, name, zone),
  CHECK (jsonb_typeof(placements) = 'array')
);

CREATE TABLE pos_shelf_inspections (
  id uuid PRIMARY KEY,
  layout_id uuid NOT NULL REFERENCES pos_shelf_layouts(id) ON DELETE CASCADE,
  checklist jsonb NOT NULL,
  notes varchar(1000),
  inspected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  inspected_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(checklist) = 'array')
);
CREATE INDEX pos_shelf_inspections_layout_idx
  ON pos_shelf_inspections (layout_id, inspected_at DESC);

CREATE TABLE pos_product_readiness (
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id),
  CHECK (jsonb_typeof(checklist) = 'object')
);

CREATE TABLE pos_blocked_checkout_events (
  id uuid PRIMARY KEY,
  attempt_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  attempted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  channel varchar(30) NOT NULL,
  reason varchar(30) NOT NULL CHECK (reason IN ('branch_hold', 'branch_discontinued', 'quality_hold')),
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_blocked_checkout_events_branch_time_idx
  ON pos_blocked_checkout_events (branch_id, attempted_at DESC);
CREATE INDEX pos_blocked_checkout_events_attempt_idx
  ON pos_blocked_checkout_events (attempt_id);
CREATE FUNCTION prevent_pos_blocked_checkout_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'POS blocked checkout events are immutable';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER pos_blocked_checkout_events_immutable
  BEFORE UPDATE OR DELETE ON pos_blocked_checkout_events
  FOR EACH ROW EXECUTE FUNCTION prevent_pos_blocked_checkout_event_mutation();
