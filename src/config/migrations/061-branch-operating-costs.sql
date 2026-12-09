CREATE TABLE branch_operating_expenses (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id),
  category varchar(40) NOT NULL,
  description varchar(300) NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL,
  reference varchar(120),
  notes varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX branch_operating_expenses_branch_date_idx
  ON branch_operating_expenses (branch_id, expense_date DESC);
CREATE INDEX branch_operating_expenses_category_date_idx
  ON branch_operating_expenses (category, expense_date DESC);
