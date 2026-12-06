ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS payment_method varchar(30) NOT NULL DEFAULT 'cash';

CREATE TABLE accounting_accounts (
  id uuid PRIMARY KEY,
  code varchar(20) NOT NULL UNIQUE,
  name varchar(120) NOT NULL,
  type varchar(20) NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_balance varchar(6) NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  active boolean NOT NULL DEFAULT true,
  system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounting_journals (
  id uuid PRIMARY KEY,
  entry_date date NOT NULL,
  description varchar(500) NOT NULL,
  source_type varchar(40),
  source_id uuid,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounting_journals_source_unique_idx
  ON accounting_journals (source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;
CREATE INDEX accounting_journals_entry_date_idx ON accounting_journals (entry_date, created_at);

CREATE TABLE accounting_journal_lines (
  id uuid PRIMARY KEY,
  journal_id uuid NOT NULL REFERENCES accounting_journals(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounting_accounts(id),
  description varchar(300),
  debit numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounting_journal_lines_account_idx ON accounting_journal_lines (account_id, journal_id);

CREATE TABLE accounting_settings (
  id varchar(40) PRIMARY KEY,
  mappings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounting_periods (
  id uuid PRIMARY KEY,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'closed' CHECK (status IN ('closed')),
  closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date <= end_date),
  UNIQUE (start_date, end_date)
);
CREATE INDEX accounting_periods_range_idx ON accounting_periods (start_date, end_date);

INSERT INTO accounting_accounts (id, code, name, type, normal_balance, system) VALUES
  ('e1400000-0000-4000-8000-000000000001', '1000', 'Kas', 'asset', 'debit', true),
  ('e1400000-0000-4000-8000-000000000002', '1010', 'Bank', 'asset', 'debit', true),
  ('e1400000-0000-4000-8000-000000000003', '1100', 'Piutang Usaha', 'asset', 'debit', true),
  ('e1400000-0000-4000-8000-000000000004', '1200', 'Persediaan', 'asset', 'debit', true),
  ('e1400000-0000-4000-8000-000000000005', '1500', 'Aset Tetap', 'asset', 'debit', true),
  ('e1400000-0000-4000-8000-000000000006', '1590', 'Akumulasi Penyusutan', 'asset', 'credit', true),
  ('e1400000-0000-4000-8000-000000000007', '2000', 'Utang Usaha', 'liability', 'credit', true),
  ('e1400000-0000-4000-8000-000000000008', '2100', 'Utang Pajak', 'liability', 'credit', true),
  ('e1400000-0000-4000-8000-000000000009', '3000', 'Modal', 'equity', 'credit', true),
  ('e1400000-0000-4000-8000-00000000000a', '3100', 'Laba Ditahan', 'equity', 'credit', true),
  ('e1400000-0000-4000-8000-00000000000b', '4000', 'Penjualan', 'revenue', 'credit', true),
  ('e1400000-0000-4000-8000-00000000000c', '5000', 'Harga Pokok Penjualan', 'expense', 'debit', true),
  ('e1400000-0000-4000-8000-00000000000d', '6000', 'Beban Operasional', 'expense', 'debit', true),
  ('e1400000-0000-4000-8000-00000000000e', '6100', 'Beban Penyusutan', 'expense', 'debit', true);

INSERT INTO accounting_settings (id, mappings) VALUES (
  'default',
  '{"salesRevenue":"4000","inventory":"1200","cogs":"5000","taxPayable":"2100","receivables":"1100","payables":"2000","operatingExpense":"6000","depreciationExpense":"6100","retainedEarnings":"3100","paymentMethods":{"cash":"1000","bank_transfer":"1010","card":"1010"}}'::jsonb
);
