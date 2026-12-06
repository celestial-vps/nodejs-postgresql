ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url varchar(500);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_email varchar(254);

CREATE TYPE enum_email_outbox_status AS ENUM ('pending', 'sending', 'sent');

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  recipient varchar(254) NOT NULL,
  payload jsonb NOT NULL,
  status enum_email_outbox_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error varchar(300),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_outbox_pending_idx
  ON email_outbox (next_attempt_at)
  WHERE status != 'sent';
