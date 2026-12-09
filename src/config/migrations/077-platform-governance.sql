CREATE TABLE branch_feature_flags (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  feature_key varchar(100) NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  rollout_percent integer NOT NULL DEFAULT 100 CHECK (rollout_percent BETWEEN 0 AND 100),
  notes varchar(500),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, feature_key)
);
CREATE INDEX branch_feature_flags_lookup_idx ON branch_feature_flags (feature_key, branch_id, enabled);

CREATE TABLE custom_field_definitions (
  id uuid PRIMARY KEY,
  entity_type varchar(20) NOT NULL CHECK (entity_type IN ('product', 'customer')),
  field_key varchar(80) NOT NULL,
  label varchar(120) NOT NULL,
  field_type varchar(20) NOT NULL CHECK (field_type IN ('text', 'number', 'date', 'boolean', 'select')),
  required boolean NOT NULL DEFAULT false,
  options jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array'),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, field_key)
);
CREATE TABLE custom_field_values (
  field_id uuid NOT NULL REFERENCES custom_field_definitions(id) ON DELETE CASCADE,
  record_id uuid NOT NULL,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (field_id, record_id)
);
CREATE INDEX custom_field_values_record_idx ON custom_field_values (record_id, field_id);
