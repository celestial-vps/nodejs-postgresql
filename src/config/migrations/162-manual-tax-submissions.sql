CREATE TABLE manual_tax_submissions (
  id uuid PRIMARY KEY,
  document_type varchar(20) NOT NULL CHECK (document_type IN ('e_faktur','e_bupot')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  document_count integer NOT NULL DEFAULT 0 CHECK (document_count >= 0),
  tax_amount numeric(16,2) NOT NULL CHECK (tax_amount >= 0),
  external_reference varchar(120),
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','exported','submitted','accepted','rejected')),
  notes varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE INDEX manual_tax_submissions_period_idx ON manual_tax_submissions(period_start DESC, document_type, status);
