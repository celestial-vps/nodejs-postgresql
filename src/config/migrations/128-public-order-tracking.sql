CREATE TABLE IF NOT EXISTS sale_public_tracking_links (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sale_public_tracking_links_expiry_idx ON sale_public_tracking_links (expires_at);
