INSERT INTO user_roles (id, code, name, active)
VALUES ('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7f', 'salesman', 'Salesman', true)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name, active = true;

UPDATE users AS u
SET role_id = r.id
FROM user_roles AS r
WHERE r.code = 'salesman'
  AND u.role = 'salesman'
  AND u.role_id IS NULL;
