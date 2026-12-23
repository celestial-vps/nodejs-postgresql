CREATE TABLE notification_delivery_rules (
  id uuid PRIMARY KEY,
  event_key varchar(80) NOT NULL CHECK (event_key IN ('payment.done','payment.failed')),
  channel varchar(20) NOT NULL CHECK (channel IN ('push','whatsapp')),
  active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_key,channel)
);
INSERT INTO notification_delivery_rules(id,event_key,channel,active)
VALUES (gen_random_uuid(),'payment.done','push',true),(gen_random_uuid(),'payment.done','whatsapp',true),
       (gen_random_uuid(),'payment.failed','push',true),(gen_random_uuid(),'payment.failed','whatsapp',true)
ON CONFLICT(event_key,channel) DO NOTHING;
