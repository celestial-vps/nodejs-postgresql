CREATE TABLE accounting_journal_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT,
  entry_date date NOT NULL,
  description varchar(500) NOT NULL,
  currency_code varchar(3) NOT NULL DEFAULT 'IDR',
  exchange_rate numeric(18,8),
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  posted_journal_id uuid REFERENCES accounting_journals(id) ON DELETE RESTRICT,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  CHECK ((status = 'draft' AND posted_journal_id IS NULL AND posted_at IS NULL) OR
         (status = 'posted' AND posted_journal_id IS NOT NULL AND posted_at IS NOT NULL))
);

CREATE TABLE accounting_journal_draft_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES accounting_journal_drafts(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounting_accounts(id) ON DELETE RESTRICT,
  description varchar(300),
  debit numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  position integer NOT NULL
);

CREATE INDEX accounting_journal_drafts_status_date_idx
  ON accounting_journal_drafts(status, entry_date DESC, created_at DESC);
CREATE INDEX accounting_journal_drafts_branch_status_idx
  ON accounting_journal_drafts(branch_id, status, entry_date DESC);
CREATE INDEX accounting_journal_draft_lines_draft_idx
  ON accounting_journal_draft_lines(draft_id, position);
