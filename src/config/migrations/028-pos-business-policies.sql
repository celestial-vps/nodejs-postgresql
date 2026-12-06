CREATE TABLE pos_business_policies (
  id smallint PRIMARY KEY CHECK (id = 1),
  currency_per_point numeric(10,2) NOT NULL DEFAULT 1.00 CHECK (currency_per_point > 0),
  spend_per_earned_point numeric(12,2) NOT NULL DEFAULT 10000.00 CHECK (spend_per_earned_point > 0),
  silver_tier_points integer NOT NULL DEFAULT 1000 CHECK (silver_tier_points > 0),
  gold_tier_points integer NOT NULL DEFAULT 5000 CHECK (gold_tier_points > silver_tier_points),
  platinum_tier_points integer NOT NULL DEFAULT 20000 CHECK (platinum_tier_points > gold_tier_points),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO pos_business_policies (id) VALUES (1);
