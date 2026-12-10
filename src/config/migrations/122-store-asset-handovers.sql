CREATE TABLE store_asset_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  asset_type varchar(24) NOT NULL CHECK (asset_type IN ('key', 'access_card', 'device', 'other')),
  asset_label varchar(160) NOT NULL,
  handed_to uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  handed_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  handover_note varchar(1000),
  status varchar(12) NOT NULL DEFAULT 'out' CHECK (status IN ('out', 'returned')),
  received_at timestamptz NOT NULL DEFAULT now(),
  returned_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  returned_at timestamptz,
  return_note varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'out' AND returned_by IS NULL AND returned_at IS NULL)
      OR (status = 'returned' AND returned_by IS NOT NULL AND returned_at IS NOT NULL))
);

CREATE INDEX store_asset_handovers_open_idx
  ON store_asset_handovers (warehouse_id, received_at DESC) WHERE status = 'out';
CREATE INDEX store_asset_handovers_history_idx
  ON store_asset_handovers (warehouse_id, created_at DESC);
CREATE UNIQUE INDEX store_asset_handovers_one_open_asset_idx
  ON store_asset_handovers (warehouse_id, asset_type, lower(asset_label)) WHERE status = 'out';
