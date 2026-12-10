ALTER TABLE sales ADD COLUMN finished_at timestamptz;

CREATE INDEX sales_finished_at_idx ON sales(finished_at) WHERE finished_at IS NOT NULL;
