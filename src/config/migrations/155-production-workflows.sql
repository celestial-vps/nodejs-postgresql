ALTER TABLE production_recipes
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN approval_status varchar(12) NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN yield_tolerance_percent numeric(6,2) NOT NULL DEFAULT 0 CHECK (yield_tolerance_percent BETWEEN 0 AND 100),
  ADD COLUMN work_instructions text,
  ADD COLUMN instruction_attachments jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(instruction_attachments) = 'array'),
  ADD COLUMN steps jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array'),
  ADD COLUMN components jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(components) = 'array');

ALTER TABLE production_recipe_materials
  ADD COLUMN substitute_material_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(substitute_material_ids) = 'array');

ALTER TABLE production_runs
  ADD COLUMN recipe_version integer,
  ADD COLUMN recipe_name varchar(160),
  ADD COLUMN target_quantity numeric(14,3),
  ADD COLUMN yield_variance_percent numeric(8,3),
  ADD COLUMN operator_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN actual_material_uses jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(actual_material_uses) = 'object'),
  ADD COLUMN byproducts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(byproducts) = 'array'),
  ADD COLUMN waste jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(waste) = 'array');

UPDATE production_runs r SET recipe_version=pr.version, recipe_name=pr.name, target_quantity=r.quantity,
  started_at=r.created_at, completed_at=r.created_at FROM production_recipes pr WHERE r.recipe_id=pr.id;
UPDATE production_runs SET target_quantity=quantity, started_at=created_at, completed_at=created_at WHERE target_quantity IS NULL;

CREATE TABLE production_recipe_versions (
  id uuid PRIMARY KEY,
  recipe_id uuid NOT NULL REFERENCES production_recipes(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  approval_status varchar(12) NOT NULL CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note varchar(500),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, version)
);

INSERT INTO production_recipe_versions(id, recipe_id, version, snapshot, approval_status, changed_by, reviewed_by, review_note, reviewed_at)
SELECT gen_random_uuid(), r.id, r.version,
  jsonb_build_object('id',r.id,'name',r.name,'productId',r.product_id,'outputQuantity',r.output_quantity,
    'notes',r.notes,'materials',COALESCE((SELECT jsonb_agg(jsonb_build_object('rawMaterialId',m.raw_material_id,'quantity',m.quantity,'substituteMaterialIds',m.substitute_material_ids)) FROM production_recipe_materials m WHERE m.recipe_id=r.id),'[]'::jsonb),
    'yieldTolerancePercent',r.yield_tolerance_percent,'workInstructions',r.work_instructions,'steps',r.steps,'components',r.components,'instructionAttachments',r.instruction_attachments),
  'approved', r.created_by, NULL, NULL, NULL
FROM production_recipes r;

CREATE TABLE production_work_orders (
  id uuid PRIMARY KEY,
  reference varchar(80) NOT NULL UNIQUE,
  recipe_id uuid NOT NULL REFERENCES production_recipes(id),
  recipe_version integer NOT NULL,
  recipe_snapshot jsonb NOT NULL CHECK (jsonb_typeof(recipe_snapshot)='object'),
  location_id uuid NOT NULL REFERENCES inventory_locations(id),
  target_quantity numeric(14,3) NOT NULL CHECK (target_quantity > 0),
  scheduled_at timestamptz NOT NULL,
  operator_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status varchar(16) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  started_at timestamptz,
  completed_at timestamptz,
  production_run_id uuid REFERENCES production_runs(id) ON DELETE SET NULL,
  notes varchar(500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX production_work_orders_schedule_idx ON production_work_orders(status, scheduled_at);
CREATE INDEX production_runs_completed_idx ON production_runs(completed_at DESC);
