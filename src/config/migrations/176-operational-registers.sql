CREATE TABLE admin_operational_records (
  id uuid PRIMARY KEY,
  module_key varchar(64) NOT NULL CHECK (module_key IN (
    'franchise-royalties','supplier-compliance','supplier-rebates','retail-media','store-incidents',
    'employee-certifications','planogram-audits','shelf-availability','digital-shelf-labels','family-accounts',
    'b2b-consolidated-billing','cash-safe-deposits','product-regulatory-documents','recall-outreach',
    'omnichannel-returns','delivery-proof','supplier-otif','branch-utility-meters','equipment-service-sla','supplier-catalog-review'
  )),
  reference varchar(64) NOT NULL UNIQUE,
  title varchar(180) NOT NULL,
  data jsonb NOT NULL CHECK (jsonb_typeof(data)='object'),
  status varchar(20) NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved','rejected','closed')),
  review_note varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_operational_records_module_status_idx
  ON admin_operational_records(module_key,status,created_at DESC);
CREATE INDEX admin_operational_records_data_gin_idx
  ON admin_operational_records USING gin(data);
