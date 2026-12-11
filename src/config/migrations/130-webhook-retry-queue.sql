ALTER TABLE integration_webhook_deliveries DROP CONSTRAINT IF EXISTS integration_webhook_deliveries_status_check;
ALTER TABLE integration_webhook_deliveries ADD CONSTRAINT integration_webhook_deliveries_status_check
  CHECK (status IN ('pending', 'sending', 'delivered', 'failed', 'dead'));
ALTER TABLE integration_webhook_deliveries ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS integration_webhook_deliveries_stale_sending_idx
  ON integration_webhook_deliveries (created_at) WHERE status='sending';
