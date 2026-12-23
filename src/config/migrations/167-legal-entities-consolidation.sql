CREATE TABLE legal_entities (
  id uuid PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  tax_id varchar(40),
  functional_currency char(3) NOT NULL DEFAULT 'IDR',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE store_branches ADD COLUMN legal_entity_id uuid REFERENCES legal_entities(id) ON DELETE SET NULL;
CREATE INDEX store_branches_legal_entity_idx ON store_branches(legal_entity_id,active);
