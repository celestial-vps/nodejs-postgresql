CREATE TABLE audit_logs (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_role varchar(50),
  action varchar(120) NOT NULL,
  resource_type varchar(80) NOT NULL,
  resource_id varchar(120),
  method varchar(10) NOT NULL,
  path varchar(500) NOT NULL,
  status_code integer NOT NULL,
  outcome varchar(10) NOT NULL CHECK (outcome IN ('success', 'failure')),
  changed_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  ip_address varchar(64),
  user_agent varchar(500),
  request_id varchar(120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_user_created_at_idx ON audit_logs (user_id, created_at DESC);
CREATE INDEX audit_logs_resource_idx ON audit_logs (resource_type, resource_id, created_at DESC);
