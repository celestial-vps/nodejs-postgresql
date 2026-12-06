CREATE TABLE IF NOT EXISTS user_roles (
  id uuid PRIMARY KEY,
  code varchar(50) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS role_id uuid;
ALTER TABLE users ALTER COLUMN role TYPE varchar(50) USING role::text;

INSERT INTO user_roles (id, code, name, active)
VALUES
  ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7d', 'admin', 'Administrator', true),
  ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7e', 'kasir', 'Kasir', true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  active = EXCLUDED.active;

UPDATE users u SET role_id = r.id
FROM user_roles r
WHERE r.code = u.role::text
  AND u.role_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_role_id_fkey'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_role_id_fkey
      FOREIGN KEY (role_id) REFERENCES user_roles(id);
  END IF;
END $$;
