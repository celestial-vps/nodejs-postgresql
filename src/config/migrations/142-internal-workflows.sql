CREATE TABLE product_change_history (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  changed_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  before_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_change_history_product_idx ON product_change_history(product_id,changed_at DESC);
CREATE OR REPLACE FUNCTION record_product_change_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_value uuid; before_json jsonb; after_json jsonb;
BEGIN
  before_json := to_jsonb(OLD) - 'updated_at'; after_json := to_jsonb(NEW) - 'updated_at';
  IF before_json IS NOT DISTINCT FROM after_json THEN RETURN NEW; END IF;
  BEGIN actor_value := NULLIF(current_setting('app.actor_id', true),'')::uuid; EXCEPTION WHEN invalid_text_representation THEN actor_value := NULL; END;
  INSERT INTO product_change_history(id,product_id,actor_id,changed_fields,before_values,after_values)
  VALUES(gen_random_uuid(),NEW.id,actor_value,
    (SELECT COALESCE(jsonb_object_agg(key,true),'{}'::jsonb) FROM jsonb_each(before_json) b(key,value) WHERE before_json->key IS DISTINCT FROM after_json->key),
    before_json,after_json);
  RETURN NEW;
END $$;
CREATE TRIGGER products_record_change_history AFTER UPDATE ON products FOR EACH ROW EXECUTE FUNCTION record_product_change_history();

CREATE TABLE product_price_change_requests (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  requested_price numeric(12,2) NOT NULL CHECK(requested_price>=0),
  previous_price numeric(12,2) NOT NULL CHECK(previous_price>=0),
  reason varchar(500) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(decided_by IS NULL OR decided_by<>requested_by)
);
CREATE UNIQUE INDEX product_price_change_pending_idx ON product_price_change_requests(product_id) WHERE status='pending';

CREATE TABLE product_replacements (
  product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  replacement_product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  reason varchar(400) NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(product_id<>replacement_product_id)
);

CREATE TABLE internal_announcements (
  id uuid PRIMARY KEY,
  title varchar(180) NOT NULL,
  body text NOT NULL,
  audience_roles text[] NOT NULL DEFAULT ARRAY['admin','cashier','kasir','salesman','customer','supplier']::text[],
  branch_id uuid REFERENCES store_branches(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE TABLE internal_announcement_reads (
  announcement_id uuid NOT NULL REFERENCES internal_announcements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(announcement_id,user_id)
);
CREATE INDEX internal_announcements_active_idx ON internal_announcements(starts_at,ends_at);

CREATE TABLE customer_service_cases (
  id uuid PRIMARY KEY,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  title varchar(180) NOT NULL,
  description text NOT NULL,
  category varchar(40) NOT NULL CHECK(category IN ('complaint','return','product_question','delivery','payment','other')),
  priority varchar(16) NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  status varchar(20) NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','waiting_customer','resolved','closed')),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  due_at timestamptz,
  resolution text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_service_cases_queue_idx ON customer_service_cases(status,priority,due_at,created_at DESC);
CREATE TABLE customer_service_case_events (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES customer_service_cases(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type varchar(30) NOT NULL,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_saved_views (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resource varchar(80) NOT NULL,
  name varchar(120) NOT NULL,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(configuration)='object'),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,resource,name)
);
CREATE UNIQUE INDEX user_saved_views_default_idx ON user_saved_views(user_id,resource) WHERE is_default;
CREATE TABLE user_ui_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preference_key varchar(100) NOT NULL,
  preference_value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,preference_key)
);
