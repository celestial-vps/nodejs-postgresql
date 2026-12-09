CREATE TABLE user_notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category varchar(24) NOT NULL CHECK (category IN ('order', 'approval', 'stock', 'payment')),
  title varchar(160) NOT NULL,
  body varchar(500) NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX user_notifications_user_created_idx
  ON user_notifications (user_id, created_at DESC, id DESC);
CREATE INDEX user_notifications_unread_idx
  ON user_notifications (user_id, read_at)
  WHERE read_at IS NULL;
