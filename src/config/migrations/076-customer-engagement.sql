CREATE TABLE customer_wishlists (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  saved_price numeric(12,2) NOT NULL CHECK (saved_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, product_id)
);
CREATE INDEX customer_wishlists_customer_idx ON customer_wishlists (customer_id, created_at DESC);

CREATE TABLE customer_stock_subscriptions (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, product_id)
);
CREATE INDEX customer_stock_subscriptions_product_idx
  ON customer_stock_subscriptions (product_id) WHERE active = true;

CREATE OR REPLACE FUNCTION notify_customer_stock_subscribers() RETURNS trigger AS $$
BEGIN
  IF OLD.stock = 0 AND NEW.stock > 0 THEN
    WITH notified AS (
      UPDATE customer_stock_subscriptions s
      SET notified_at = now()
      FROM customers c
      WHERE s.product_id = NEW.id AND s.active = true AND s.notified_at IS NULL
        AND c.id = s.customer_id AND c.user_id IS NOT NULL
      RETURNING c.user_id, s.id AS subscription_id, s.product_id
    )
    INSERT INTO user_notifications (id, user_id, category, title, body, data)
    SELECT gen_random_uuid(), n.user_id, 'stock', 'Produk tersedia kembali',
           NEW.name || ' (' || NEW.sku || ') sudah tersedia kembali.',
           jsonb_build_object('productId', n.product_id, 'subscriptionId', n.subscription_id)
    FROM notified n;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER products_notify_stock_subscribers
AFTER UPDATE OF stock ON products
FOR EACH ROW
WHEN (OLD.stock = 0 AND NEW.stock > 0)
EXECUTE FUNCTION notify_customer_stock_subscribers();

CREATE TABLE product_compatibilities (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  compatible_product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  note varchar(240),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (product_id <> compatible_product_id),
  UNIQUE (product_id, compatible_product_id)
);
CREATE INDEX product_compatibilities_product_idx ON product_compatibilities (product_id);

CREATE TABLE customer_sale_surveys (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  reason varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sale_id)
);
CREATE INDEX customer_sale_surveys_customer_idx ON customer_sale_surveys (customer_id, created_at DESC);
