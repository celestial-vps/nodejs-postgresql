CREATE TABLE pos_registers (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  code varchar(40) NOT NULL,
  name varchar(120) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, code)
);
CREATE INDEX pos_registers_branch_active_idx ON pos_registers (branch_id, active);

CREATE TABLE pos_register_user_preferences (
  register_id uuid NOT NULL REFERENCES pos_registers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (register_id, user_id)
);

CREATE TABLE pos_register_favorite_products (
  register_id uuid NOT NULL REFERENCES pos_registers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (register_id, user_id, product_id)
);
CREATE TABLE pos_register_favorite_categories (
  register_id uuid NOT NULL REFERENCES pos_registers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES product_categories(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (register_id, user_id, category_id)
);
