CREATE TABLE sustainability_emission_activities (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES store_branches(id) ON DELETE RESTRICT,
  activity_date date NOT NULL,
  category varchar(24) NOT NULL CHECK (category IN ('electricity','fuel','refrigerant','freight','waste','other')),
  description varchar(240) NOT NULL,
  quantity numeric(16,4) NOT NULL CHECK (quantity > 0),
  unit varchar(24) NOT NULL,
  emission_factor numeric(16,8) NOT NULL CHECK (emission_factor >= 0),
  factor_source varchar(240) NOT NULL,
  kg_co2e numeric(24,8) NOT NULL CHECK (kg_co2e >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sustainability_emissions_branch_date_idx
  ON sustainability_emission_activities(branch_id, activity_date DESC);
CREATE INDEX sustainability_emissions_category_date_idx
  ON sustainability_emission_activities(category, activity_date DESC);
