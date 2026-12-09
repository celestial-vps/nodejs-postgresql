CREATE TABLE scheduled_custom_reports (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_email varchar(254) NOT NULL,
  report_types jsonb NOT NULL CHECK (jsonb_typeof(report_types) = 'array'),
  frequency varchar(12) NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  send_hour smallint NOT NULL CHECK (send_hour BETWEEN 0 AND 23),
  send_minute smallint NOT NULL CHECK (send_minute BETWEEN 0 AND 59),
  weekday smallint CHECK (weekday BETWEEN 0 AND 6),
  day_of_month smallint CHECK (day_of_month BETWEEN 1 AND 28),
  timezone varchar(80) NOT NULL DEFAULT 'Asia/Jakarta',
  active boolean NOT NULL DEFAULT true,
  last_run_period varchar(40),
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (frequency = 'daily' AND weekday IS NULL AND day_of_month IS NULL) OR
    (frequency = 'weekly' AND weekday IS NOT NULL AND day_of_month IS NULL) OR
    (frequency = 'monthly' AND weekday IS NULL AND day_of_month IS NOT NULL)
  )
);

CREATE INDEX scheduled_custom_reports_due_idx
  ON scheduled_custom_reports (active, send_hour, send_minute);
