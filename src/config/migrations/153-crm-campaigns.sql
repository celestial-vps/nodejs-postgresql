CREATE TABLE crm_campaigns (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL,
  segment varchar(20) NOT NULL CHECK (segment IN ('champions', 'loyal', 'new', 'at_risk', 'dormant', 'promising')),
  channel varchar(12) NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  message varchar(1000) NOT NULL,
  offer_type varchar(12) NOT NULL CHECK (offer_type IN ('percent', 'amount')),
  offer_value numeric(10,2) NOT NULL CHECK (offer_value > 0),
  minimum_subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_subtotal >= 0),
  coupon_code varchar(40) NOT NULL UNIQUE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  audience_count integer NOT NULL DEFAULT 0 CHECK (audience_count >= 0),
  status varchar(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'ended')),
  promotion_id uuid REFERENCES pos_promotions(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (offer_type <> 'percent' OR offer_value <= 100)
);
CREATE INDEX crm_campaigns_status_idx ON crm_campaigns(status, starts_at, ends_at);
