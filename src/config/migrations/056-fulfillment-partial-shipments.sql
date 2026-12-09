ALTER TABLE fulfillment_orders
  DROP CONSTRAINT fulfillment_orders_status_check;
ALTER TABLE fulfillment_orders
  ADD CONSTRAINT fulfillment_orders_status_check
    CHECK (status IN ('pending', 'picking', 'packed', 'ready', 'partially_shipped', 'shipped', 'delivered', 'collected', 'cancelled'));

CREATE TABLE fulfillment_shipments (
  id uuid PRIMARY KEY,
  fulfillment_order_id uuid NOT NULL REFERENCES fulfillment_orders(id) ON DELETE CASCADE,
  carrier varchar(120) NOT NULL,
  tracking_number varchar(160) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'shipped'
    CHECK (status IN ('shipped', 'delivered', 'cancelled')),
  shipped_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'delivered' AND delivered_at IS NOT NULL) OR status <> 'delivered')
);
CREATE INDEX fulfillment_shipments_order_idx
  ON fulfillment_shipments (fulfillment_order_id, created_at);

CREATE TABLE fulfillment_shipment_lines (
  id uuid PRIMARY KEY,
  shipment_id uuid NOT NULL REFERENCES fulfillment_shipments(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id),
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  UNIQUE (shipment_id, sale_item_id)
);
CREATE INDEX fulfillment_shipment_lines_sale_item_idx
  ON fulfillment_shipment_lines (sale_item_id);
