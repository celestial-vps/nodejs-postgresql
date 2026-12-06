ALTER TABLE sales ADD COLUMN IF NOT EXISTS payment_url varchar(1000);

CREATE TABLE daily_report_runs (
  report_date date PRIMARY KEY,
  status varchar(20) NOT NULL CHECK (status IN ('sending', 'sent')),
  lease_until timestamptz NOT NULL,
  sent_at timestamptz,
  last_error varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
