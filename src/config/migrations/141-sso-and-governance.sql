CREATE TABLE sso_login_states (
  state_hash char(64) PRIMARY KEY,
  provider varchar(40) NOT NULL,
  nonce varchar(100) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sso_login_states_expiry_idx ON sso_login_states (expires_at);

CREATE TABLE sso_login_results (
  code_hash char(64) PRIMARY KEY,
  encrypted_result text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sso_login_results_expiry_idx ON sso_login_results (expires_at);

CREATE TABLE access_review_campaigns (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','cancelled')),
  due_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE access_review_items (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES access_review_campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_code varchar(40) NOT NULL,
  branch_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  decision varchar(16) CHECK (decision IN ('retain','revoke','change')),
  decision_note varchar(500),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(campaign_id,user_id)
);
CREATE INDEX access_review_items_pending_idx ON access_review_items (campaign_id,decision);

CREATE TABLE sensitive_export_requests (
  id uuid PRIMARY KEY,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  export_type varchar(80) NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason varchar(500) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','completed','expired')),
  approver_id uuid REFERENCES users(id) ON DELETE SET NULL,
  decision_note varchar(500),
  approved_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approver_id IS NULL OR approver_id<>requester_id)
);

CREATE TABLE report_kpi_definitions (
  id uuid PRIMARY KEY,
  code varchar(60) NOT NULL UNIQUE,
  label varchar(120) NOT NULL,
  metric varchar(40) NOT NULL CHECK (metric IN ('sales_net','sales_count','average_order_value','units_sold','gross_margin','return_rate')),
  active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE storefront_analytics_events (
  id uuid PRIMARY KEY,
  session_hash char(64) NOT NULL,
  event_id varchar(120) NOT NULL,
  event_name varchar(24) NOT NULL CHECK (event_name IN ('visit','product_view','add_to_cart','checkout_started','purchase')),
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  sale_id uuid REFERENCES sales(id) ON DELETE SET NULL,
  branch_id uuid REFERENCES store_branches(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(session_hash,event_id)
);
CREATE INDEX storefront_analytics_funnel_idx ON storefront_analytics_events (occurred_at,event_name);
