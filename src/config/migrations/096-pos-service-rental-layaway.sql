CREATE TABLE pos_service_tickets (
  id uuid PRIMARY KEY,
  ticket_number varchar(40) NOT NULL UNIQUE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  serial_number varchar(120),
  title varchar(180) NOT NULL,
  description text,
  status varchar(24) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','in_progress','waiting_customer','ready','completed','cancelled')),
  scheduled_due_at timestamptz,
  delay_reason varchar(500),
  estimated_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  actual_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (actual_cost >= 0),
  customer_configuration jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(customer_configuration) = 'object'),
  configuration_approval_required boolean NOT NULL DEFAULT false,
  configuration_approval_status varchar(20) NOT NULL DEFAULT 'not_required'
    CHECK (configuration_approval_status IN ('not_required','pending','approved','rejected')),
  configuration_approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  configuration_approved_at timestamptz,
  configuration_decision_note varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT configuration_approval_required OR customer_id IS NOT NULL),
  CHECK (
    (configuration_approval_required AND configuration_approval_status <> 'not_required')
    OR (NOT configuration_approval_required AND configuration_approval_status = 'not_required')
  )
);
CREATE INDEX pos_service_tickets_queue_idx ON pos_service_tickets(status, scheduled_due_at, created_at DESC);
CREATE INDEX pos_service_tickets_customer_idx ON pos_service_tickets(customer_id, created_at DESC);

CREATE TABLE pos_service_instruction_templates (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  description varchar(1000),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_service_instruction_templates_active_idx
  ON pos_service_instruction_templates(active, code);

CREATE TABLE pos_service_instruction_template_steps (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES pos_service_instruction_templates(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position > 0),
  component_name varchar(120) NOT NULL,
  work_description varchar(500) NOT NULL,
  due_offset_hours integer CHECK (due_offset_hours IS NULL OR due_offset_hours BETWEEN 0 AND 87600),
  UNIQUE(template_id, position)
);

ALTER TABLE pos_service_tickets
  ADD COLUMN instruction_template_id uuid
    REFERENCES pos_service_instruction_templates(id) ON DELETE SET NULL;

CREATE TABLE pos_service_ticket_steps (
  id uuid PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES pos_service_tickets(id) ON DELETE CASCADE,
  component_name varchar(120) NOT NULL,
  work_description varchar(500) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_progress','blocked','completed','skipped')),
  scheduled_due_at timestamptz,
  delay_reason varchar(500),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_service_ticket_steps_ticket_idx ON pos_service_ticket_steps(ticket_id, created_at);

CREATE TABLE pos_rentals (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  deposit_amount numeric(14,2) NOT NULL CHECK (deposit_amount >= 0),
  due_at timestamptz NOT NULL,
  condition_before jsonb NOT NULL CHECK (jsonb_typeof(condition_before) = 'object'),
  condition_after jsonb CHECK (condition_after IS NULL OR jsonb_typeof(condition_after) = 'object'),
  status varchar(20) NOT NULL DEFAULT 'rented'
    CHECK (status IN ('rented','returned','damaged','lost','cancelled')),
  return_note varchar(500),
  checked_out_by uuid REFERENCES users(id) ON DELETE SET NULL,
  returned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  checked_out_at timestamptz NOT NULL DEFAULT now(),
  returned_at timestamptz
);
CREATE INDEX pos_rentals_status_due_idx ON pos_rentals(status, due_at);
CREATE INDEX pos_rentals_customer_idx ON pos_rentals(customer_id, checked_out_at DESC);

CREATE TABLE pos_layaways (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES inventory_locations(id) ON DELETE RESTRICT,
  total_amount numeric(14,2) NOT NULL CHECK (total_amount > 0),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= total_amount),
  status varchar(24) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','ready_for_pickup','collected','cancelled')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_layaways_status_created_idx ON pos_layaways(status, created_at DESC);
CREATE INDEX pos_layaways_customer_idx ON pos_layaways(customer_id, created_at DESC);

CREATE TABLE pos_layaway_lines (
  id uuid PRIMARY KEY,
  layaway_id uuid NOT NULL REFERENCES pos_layaways(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total = round(quantity * unit_price, 2)),
  UNIQUE(layaway_id, product_id)
);
CREATE INDEX pos_layaway_lines_product_idx ON pos_layaway_lines(product_id);

CREATE TABLE pos_layaway_schedules (
  id uuid PRIMARY KEY,
  layaway_id uuid NOT NULL REFERENCES pos_layaways(id) ON DELETE CASCADE,
  due_on date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= amount),
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partial','paid')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_layaway_schedules_due_idx ON pos_layaway_schedules(due_on, status);

CREATE TABLE pos_layaway_payments (
  id uuid PRIMARY KEY,
  layaway_id uuid NOT NULL REFERENCES pos_layaways(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method varchar(40) NOT NULL,
  reference varchar(120),
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_layaway_payments_layaway_idx ON pos_layaway_payments(layaway_id, received_at);

CREATE TABLE pos_special_orders (
  id uuid PRIMARY KEY,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  quoted_price numeric(14,2) CHECK (quoted_price IS NULL OR quoted_price >= 0),
  expected_at date,
  status varchar(24) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','quoted','approved','ordered','received','fulfilled','cancelled')),
  notes varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_special_orders_queue_idx ON pos_special_orders(status, expected_at, created_at DESC);
CREATE INDEX pos_special_orders_vendor_idx ON pos_special_orders(vendor_id, status, created_at DESC);
