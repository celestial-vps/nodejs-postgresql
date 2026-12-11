CREATE TABLE IF NOT EXISTS marketplace_oauth_states (
  state_hash char(64) PRIMARY KEY,
  channel varchar(24) NOT NULL,
  store_key varchar(120) NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketplace_oauth_states_expiry_idx ON marketplace_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS marketplace_provider_connections (
  id uuid PRIMARY KEY,
  channel varchar(24) NOT NULL,
  store_key varchar(120) NOT NULL,
  provider varchar(24) NOT NULL,
  external_store_id varchar(180),
  access_token_ciphertext text NOT NULL,
  refresh_token_ciphertext text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  granted_scopes text[] NOT NULL DEFAULT '{}',
  status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked','error')),
  last_error varchar(500),
  connected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(channel, store_key)
);
CREATE INDEX IF NOT EXISTS marketplace_provider_connections_status_idx ON marketplace_provider_connections(status, channel);
