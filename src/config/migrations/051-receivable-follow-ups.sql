CREATE TABLE accounting_receivable_followups (
  id uuid PRIMARY KEY,
  open_item_id uuid NOT NULL REFERENCES accounting_open_items(id) ON DELETE CASCADE,
  contact_method varchar(16) NOT NULL
    CHECK (contact_method IN ('phone', 'email', 'whatsapp', 'in_person', 'other')),
  note varchar(1000) NOT NULL,
  contacted_at timestamptz NOT NULL DEFAULT now(),
  next_follow_up_at timestamptz,
  reminder_notified_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX accounting_receivable_followups_item_idx
  ON accounting_receivable_followups (open_item_id, created_at DESC);
CREATE INDEX accounting_receivable_followups_due_idx
  ON accounting_receivable_followups (next_follow_up_at)
  WHERE next_follow_up_at IS NOT NULL AND reminder_notified_at IS NULL;

ALTER TABLE user_notifications
  DROP CONSTRAINT user_notifications_category_check,
  ADD CONSTRAINT user_notifications_category_check
    CHECK (category IN ('order', 'approval', 'stock', 'payment', 'accounting'));
