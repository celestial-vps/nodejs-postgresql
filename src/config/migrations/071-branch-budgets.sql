CREATE TABLE branch_budgets (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  budget_month date NOT NULL CHECK (EXTRACT(DAY FROM budget_month) = 1),
  category varchar(40) NOT NULL,
  budget_amount numeric(14,2) NOT NULL CHECK (budget_amount >= 0),
  notes varchar(1000),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, budget_month, category)
);

CREATE INDEX branch_budgets_month_category_idx ON branch_budgets (budget_month, category);
