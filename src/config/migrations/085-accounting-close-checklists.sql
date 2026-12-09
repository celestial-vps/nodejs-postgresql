CREATE TABLE accounting_close_checklists (
  id uuid PRIMARY KEY,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'ready')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_close_checklists_range_check CHECK (start_date <= end_date),
  CONSTRAINT accounting_close_checklists_range_unique UNIQUE (start_date, end_date)
);

CREATE TABLE accounting_close_checklist_tasks (
  id uuid PRIMARY KEY,
  checklist_id uuid NOT NULL REFERENCES accounting_close_checklists(id) ON DELETE CASCADE,
  task_code varchar(60) NOT NULL,
  title varchar(180) NOT NULL,
  position integer NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'approved', 'rejected')),
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  completion_note varchar(1000),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_close_checklist_tasks_code_unique UNIQUE (checklist_id, task_code)
);

CREATE INDEX accounting_close_checklist_tasks_order_idx
  ON accounting_close_checklist_tasks (checklist_id, position);
