CREATE TABLE customer_privacy_retention_actions (
  id uuid PRIMARY KEY,
  data_category varchar(40) NOT NULL,
  target_id uuid NOT NULL,
  action varchar(40) NOT NULL,
  reason varchar(1000) NOT NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_privacy_retention_actions_target_idx
  ON customer_privacy_retention_actions (data_category, target_id, created_at DESC);
