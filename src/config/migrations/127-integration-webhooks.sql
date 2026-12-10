CREATE TABLE IF NOT EXISTS integration_api_keys (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  key_prefix varchar(16) NOT NULL,
  secret_hash char(64) NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  rate_limit_per_minute integer NOT NULL DEFAULT 120 CHECK (rate_limit_per_minute BETWEEN 1 AND 10000),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS integration_api_keys_active_idx ON integration_api_keys (created_at DESC) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS integration_webhook_endpoints (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  url varchar(2000) NOT NULL,
  secret varchar(160) NOT NULL,
  events text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS integration_webhook_deliveries (
  id uuid PRIMARY KEY,
  endpoint_id uuid REFERENCES integration_webhook_endpoints(id) ON DELETE SET NULL,
  event_name varchar(120) NOT NULL,
  payload jsonb NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  response_status integer,
  response_excerpt varchar(1000),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS integration_webhook_deliveries_retry_idx ON integration_webhook_deliveries (next_attempt_at, created_at) WHERE status IN ('pending', 'failed');
CREATE INDEX IF NOT EXISTS integration_webhook_deliveries_endpoint_idx ON integration_webhook_deliveries (endpoint_id, created_at DESC);
