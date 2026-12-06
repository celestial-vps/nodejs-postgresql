ALTER TABLE payment_settlement_imports
  ADD COLUMN provider_sync_key varchar(120),
  ADD COLUMN provider_sync_hash varchar(64);

CREATE UNIQUE INDEX payment_settlement_imports_provider_sync_key_idx
  ON payment_settlement_imports (provider_sync_key)
  WHERE provider_sync_key IS NOT NULL;

ALTER TABLE payment_settlement_rows
  ADD COLUMN provider_transaction_id varchar(160),
  ADD COLUMN provider_status varchar(30),
  ADD COLUMN provider_settlement_status varchar(30);

CREATE INDEX payment_settlement_rows_provider_transaction_id_idx
  ON payment_settlement_rows (provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
