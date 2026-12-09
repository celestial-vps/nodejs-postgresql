CREATE TABLE store_branches (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  address varchar(500),
  phone varchar(30),
  timezone varchar(80) NOT NULL DEFAULT 'Asia/Jakarta',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO store_branches (id, code, name)
VALUES ('e3600000-0000-4000-8000-000000000001', 'MAIN', 'Cabang Utama');

ALTER TABLE inventory_warehouses
  ADD COLUMN branch_id uuid REFERENCES store_branches(id) ON DELETE RESTRICT;

UPDATE inventory_warehouses
SET branch_id = 'e3600000-0000-4000-8000-000000000001'
WHERE branch_id IS NULL;

ALTER TABLE inventory_warehouses
  ALTER COLUMN branch_id SET NOT NULL;

CREATE INDEX inventory_warehouses_branch_id_idx
  ON inventory_warehouses (branch_id, active);

CREATE TABLE user_branch_access (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, branch_id)
);

CREATE INDEX user_branch_access_branch_id_idx
  ON user_branch_access (branch_id, user_id);

INSERT INTO user_branch_access (user_id, branch_id)
SELECT id, 'e3600000-0000-4000-8000-000000000001'
FROM users;
