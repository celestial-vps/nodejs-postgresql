ALTER TABLE support_tickets
  ADD COLUMN assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN response_due_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  ADD COLUMN sla_notified_at timestamptz;

UPDATE support_tickets SET response_due_at = created_at + interval '24 hours';

ALTER TABLE support_ticket_messages
  ADD COLUMN attachment_url varchar(500),
  ADD COLUMN attachment_name varchar(255),
  ADD COLUMN attachment_mime varchar(100),
  ADD COLUMN attachment_size integer;

ALTER TABLE support_tickets ALTER COLUMN response_due_at DROP NOT NULL;

CREATE TABLE support_ticket_reads (
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(ticket_id, user_id)
);

CREATE TABLE support_ticket_events (
  id uuid PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type varchar(32) NOT NULL CHECK (event_type IN ('status_changed', 'assigned', 'unassigned', 'sla_overdue')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX support_tickets_assignee_idx ON support_tickets (assigned_to, status, updated_at DESC);
CREATE INDEX support_tickets_sla_due_idx ON support_tickets (response_due_at) WHERE status IN ('open', 'in_progress') AND sla_notified_at IS NULL;
CREATE INDEX support_ticket_events_history_idx ON support_ticket_events (ticket_id, created_at DESC);

ALTER TABLE user_notifications DROP CONSTRAINT IF EXISTS user_notifications_category_check;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_category_check
  CHECK (category IN ('order', 'approval', 'stock', 'payment', 'accounting', 'operations', 'support'));
