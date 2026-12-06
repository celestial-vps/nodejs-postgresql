INSERT INTO user_roles (id, code, name, active)
VALUES
  ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7f', 'salesman', 'Salesman', true),
  ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e80', 'customer', 'Customer', true)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name, active = true;

UPDATE users AS u
SET role_id = r.id
FROM user_roles AS r
WHERE r.code = u.role
  AND r.code IN ('salesman', 'customer')
  AND u.role_id IS NULL;
