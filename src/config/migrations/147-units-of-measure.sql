CREATE TABLE units_of_measure (
  id uuid PRIMARY KEY,
  code varchar(30) NOT NULL UNIQUE,
  name varchar(80) NOT NULL,
  dimension varchar(40) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT units_of_measure_code_check CHECK (length(trim(code)) > 0),
  CONSTRAINT units_of_measure_name_check CHECK (length(trim(name)) > 0),
  CONSTRAINT units_of_measure_dimension_check CHECK (length(trim(dimension)) > 0)
);

CREATE TABLE unit_conversions (
  id uuid PRIMARY KEY,
  from_unit_id uuid NOT NULL REFERENCES units_of_measure(id),
  to_unit_id uuid NOT NULL REFERENCES units_of_measure(id),
  factor numeric(18,8) NOT NULL CHECK (factor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unit_conversions_distinct_units CHECK (from_unit_id <> to_unit_id),
  UNIQUE (from_unit_id, to_unit_id)
);
