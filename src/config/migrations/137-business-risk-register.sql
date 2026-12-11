CREATE TABLE business_risk_registers (
  id uuid PRIMARY KEY,
  branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  title varchar(180) NOT NULL,
  category varchar(32) NOT NULL CHECK (category IN ('supplier','warehouse','branch','channel','financial','people','technology','compliance','other')),
  severity smallint NOT NULL CHECK (severity BETWEEN 1 AND 5),
  likelihood smallint NOT NULL CHECK (likelihood BETWEEN 1 AND 5),
  owner_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  mitigation text NOT NULL,
  review_due_at date,
  status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','mitigating','accepted','resolved')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_risk_register_status_due_idx ON business_risk_registers(status,review_due_at);
CREATE INDEX business_risk_register_branch_idx ON business_risk_registers(branch_id,severity DESC,likelihood DESC);

CREATE TABLE business_risk_register_events (
  id uuid PRIMARY KEY,
  risk_id uuid NOT NULL REFERENCES business_risk_registers(id) ON DELETE CASCADE,
  action varchar(16) NOT NULL CHECK (action IN ('created','updated')),
  reason varchar(500),
  snapshot jsonb NOT NULL,
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_risk_register_events_history_idx ON business_risk_register_events(risk_id,created_at DESC);
