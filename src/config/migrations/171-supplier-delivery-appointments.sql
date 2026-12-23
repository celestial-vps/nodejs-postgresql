CREATE TABLE supplier_delivery_appointments (
  id uuid PRIMARY KEY,
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  warehouse_id uuid NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
  dock_code varchar(40) NOT NULL,
  carrier_name varchar(160),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','arrived','unloading','completed','cancelled')),
  notes varchar(1000),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE UNIQUE INDEX supplier_delivery_appointments_active_po_idx
  ON supplier_delivery_appointments(purchase_order_id) WHERE status <> 'cancelled';
CREATE INDEX supplier_delivery_appointments_slot_idx
  ON supplier_delivery_appointments(warehouse_id,dock_code,starts_at)
  WHERE status <> 'cancelled';
