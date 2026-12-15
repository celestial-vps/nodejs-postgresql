CREATE TABLE IF NOT EXISTS navigation_menus (
  menu_key varchar(120) PRIMARY KEY,
  label varchar(120) NOT NULL,
  path varchar(240) NOT NULL,
  icon varchar(16) NOT NULL DEFAULT '',
  group_key varchar(80) NOT NULL,
  group_label varchar(120) NOT NULL,
  group_order integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  collapsible boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS role_navigation_menus (
  role_id uuid NOT NULL REFERENCES user_roles(id) ON DELETE CASCADE,
  menu_key varchar(120) NOT NULL REFERENCES navigation_menus(menu_key) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, menu_key)
);

CREATE INDEX IF NOT EXISTS role_navigation_menus_menu_idx ON role_navigation_menus(menu_key);
