ALTER TABLE role_navigation_menus
  ADD COLUMN IF NOT EXISTS allow_read boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_create boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_update boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_delete boolean NOT NULL DEFAULT false;

UPDATE role_navigation_menus assignment
SET allow_read = true,
    allow_create = role.code = 'admin' OR (role.code IN ('kasir', 'salesman') AND assignment.menu_key = 'main.sales'),
    allow_update = role.code = 'admin' OR (role.code IN ('kasir', 'salesman') AND assignment.menu_key = 'main.sales'),
    allow_delete = role.code = 'admin'
FROM user_roles role
WHERE role.id = assignment.role_id;
