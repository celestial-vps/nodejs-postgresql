CREATE TABLE customer_marketing_preferences (
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel VARCHAR(12) NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  consent BOOLEAN NOT NULL DEFAULT false,
  source VARCHAR(24) NOT NULL DEFAULT 'customer_portal',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (customer_id, channel)
);

CREATE TABLE customer_marketing_consent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel VARCHAR(12) NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  previous_consent BOOLEAN NOT NULL,
  new_consent BOOLEAN NOT NULL,
  source VARCHAR(24) NOT NULL DEFAULT 'customer_portal',
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX customer_marketing_consent_events_history_idx
  ON customer_marketing_consent_events (customer_id, created_at DESC);
