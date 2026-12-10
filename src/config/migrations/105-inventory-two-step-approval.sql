ALTER TABLE inventory_approvals
  ADD COLUMN approval_step smallint NOT NULL DEFAULT 0 CHECK (approval_step BETWEEN 0 AND 2),
  ADD COLUMN first_approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN first_approved_at timestamptz,
  ADD CONSTRAINT inventory_approval_first_step_pair_check
    CHECK ((approval_step = 0 AND first_approved_by IS NULL AND first_approved_at IS NULL)
        OR (approval_step >= 1 AND first_approved_by IS NOT NULL AND first_approved_at IS NOT NULL));

CREATE TABLE inventory_approval_steps (
  id uuid PRIMARY KEY,
  approval_id uuid NOT NULL REFERENCES inventory_approvals(id) ON DELETE CASCADE,
  step smallint NOT NULL CHECK (step BETWEEN 1 AND 2),
  decision varchar(12) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (approval_id, step)
);
CREATE INDEX inventory_approval_steps_parent_idx ON inventory_approval_steps(approval_id, step);
