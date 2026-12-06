ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_phone varchar(20);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_whatsapp_opt_in boolean NOT NULL DEFAULT false;

CREATE TYPE enum_push_devices_platform AS ENUM ('android', 'ios', 'web');
CREATE TABLE push_devices (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform enum_push_devices_platform NOT NULL,
  active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_devices_user_active_idx ON push_devices (user_id) WHERE active = true;

CREATE TYPE enum_notification_outbox_channel AS ENUM ('whatsapp', 'push');
CREATE TYPE enum_notification_outbox_status AS ENUM ('pending', 'sending', 'sent');
CREATE TABLE notification_outbox (
  id uuid PRIMARY KEY,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  channel enum_notification_outbox_channel NOT NULL,
  recipient varchar(254),
  payload jsonb NOT NULL,
  status enum_notification_outbox_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error varchar(300),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sale_id, channel)
);
CREATE INDEX notification_outbox_pending_idx
  ON notification_outbox (channel, next_attempt_at)
  WHERE status != 'sent';
