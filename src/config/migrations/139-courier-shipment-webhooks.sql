ALTER TABLE fulfillment_shipments
  ADD COLUMN carrier_provider varchar(40),
  ADD COLUMN provider_shipment_id varchar(180),
  ADD COLUMN provider_tracking_id varchar(180);

CREATE UNIQUE INDEX fulfillment_shipments_provider_order_uq
  ON fulfillment_shipments (carrier_provider, provider_shipment_id)
  WHERE carrier_provider IS NOT NULL AND provider_shipment_id IS NOT NULL;
CREATE UNIQUE INDEX fulfillment_shipments_provider_tracking_uq
  ON fulfillment_shipments (carrier_provider, provider_tracking_id)
  WHERE carrier_provider IS NOT NULL AND provider_tracking_id IS NOT NULL;

CREATE TABLE courier_webhook_events (
  id uuid PRIMARY KEY,
  provider varchar(40) NOT NULL,
  event_key varchar(200) NOT NULL,
  provider_shipment_id varchar(180),
  provider_tracking_id varchar(180),
  provider_status varchar(80),
  payload jsonb NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','unmatched','failed')),
  error_message varchar(1000),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, event_key)
);
CREATE INDEX courier_webhook_events_received_idx ON courier_webhook_events (status, received_at);
