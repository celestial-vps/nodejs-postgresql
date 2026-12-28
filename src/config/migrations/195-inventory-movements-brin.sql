-- migrate:no-transaction
-- Date-range reads over inventory_movements (stock cards, period reports) have no index on created_at alone; the
-- existing btree indexes lead with item or location. Movements are append-only, so the physical row order follows
-- created_at and a BRIN index (a few kB per million rows) lets those scans skip most of the table.
-- hr_attendance_records already has a btree on attendance_date, and journal-line reports filter by the journal
-- date on accounting_journals, so neither gets one.
CREATE INDEX CONCURRENTLY IF NOT EXISTS inventory_movements_created_at_brin
  ON inventory_movements USING brin (created_at) WITH (pages_per_range = 32);
