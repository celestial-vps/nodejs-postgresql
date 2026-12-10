import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createCustomerEngagementService(db = sequelize) {
  async function customerForUser(userId) {
    const [customer] = await db.query(
      `SELECT id FROM customers WHERE user_id = :userId AND active = true`,
      { replacements: { userId }, type: QueryTypes.SELECT }
    );
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  async function activeProduct(productId) {
    const [product] = await db.query(
      `SELECT id, name, sku, sale_price AS "salePrice", stock, category
       FROM products WHERE id = :productId AND active = true`,
      { replacements: { productId }, type: QueryTypes.SELECT }
    );
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    return product;
  }

  return {
    async listWishlist(userId) {
      const customer = await customerForUser(userId);
      return db.query(
        `SELECT w.id, w.product_id AS "productId", p.name, p.sku,
                w.saved_price AS "savedPrice", p.sale_price AS "currentPrice",
                p.stock, p.sale_price < w.saved_price AS "priceDropped",
                p.sale_price > w.saved_price AS "priceIncreased", w.created_at AS "createdAt"
         FROM customer_wishlists w JOIN products p ON p.id = w.product_id
         WHERE w.customer_id = :customerId AND p.active = true
         ORDER BY w.created_at DESC, w.id`,
        { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
      );
    },

    async addWishlist(userId, productId) {
      const customer = await customerForUser(userId);
      const product = await activeProduct(productId);
      const [row] = await db.query(
        `INSERT INTO customer_wishlists (id, customer_id, product_id, saved_price)
         VALUES (:id, :customerId, :productId, :price)
         ON CONFLICT (customer_id, product_id) DO UPDATE SET product_id = EXCLUDED.product_id
         RETURNING id, product_id AS "productId", saved_price AS "savedPrice", created_at AS "createdAt"`,
        { replacements: { id: randomUUID(), customerId: customer.id, productId, price: product.salePrice }, type: QueryTypes.SELECT }
      );
      return { ...row, name: product.name, sku: product.sku, currentPrice: product.salePrice, stock: product.stock };
    },

    async removeWishlist(userId, productId) {
      const customer = await customerForUser(userId);
      const [, metadata] = await db.query(
        `DELETE FROM customer_wishlists WHERE customer_id = :customerId AND product_id = :productId`,
        { replacements: { customerId: customer.id, productId } }
      );
      if (!metadata?.rowCount) throw new AppError(404, 'WISHLIST_ITEM_NOT_FOUND', 'Produk tidak ada di wishlist');
      return { removed: true };
    },

    async createWishlistShare(userId) {
      const customer = await customerForUser(userId);
      const [count] = await db.query(`SELECT count(*)::integer AS count
        FROM customer_wishlists WHERE customer_id = :customerId`, {
        replacements: { customerId: customer.id }, type: QueryTypes.SELECT
      });
      if (!count?.count) throw new AppError(409, 'WISHLIST_EMPTY', 'Tambahkan produk ke wishlist sebelum membagikannya');
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [share] = await db.query(`INSERT INTO customer_wishlist_shares (id, customer_id, token_hash)
        VALUES (:id, :customerId, :tokenHash)
        RETURNING id, expires_at AS "expiresAt"`, {
        replacements: { id: randomUUID(), customerId: customer.id, tokenHash }, type: QueryTypes.SELECT
      });
      return { ...share, token };
    },

    async getSharedWishlist(token) {
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [share] = await db.query(`SELECT id, expires_at AS "expiresAt"
        FROM customer_wishlist_shares WHERE token_hash = :tokenHash
          AND revoked_at IS NULL AND expires_at > NOW()`, {
        replacements: { tokenHash }, type: QueryTypes.SELECT
      });
      if (!share) throw new AppError(404, 'WISHLIST_SHARE_NOT_FOUND', 'Tautan wishlist tidak berlaku atau sudah kedaluwarsa');
      const items = await db.query(`SELECT p.id AS "productId", p.name, p.sku, p.sale_price AS "currentPrice", p.stock
        FROM customer_wishlist_shares s
        JOIN customer_wishlists w ON w.customer_id = s.customer_id
        JOIN products p ON p.id = w.product_id AND p.active = true
        WHERE s.id = :id ORDER BY w.created_at DESC`, {
        replacements: { id: share.id }, type: QueryTypes.SELECT
      });
      return { expiresAt: share.expiresAt, items };
    },

    async revokeWishlistShare(userId, id) {
      const customer = await customerForUser(userId);
      const [share] = await db.query(`UPDATE customer_wishlist_shares SET revoked_at = NOW()
        WHERE id = :id AND customer_id = :customerId AND revoked_at IS NULL
        RETURNING id`, {
        replacements: { id, customerId: customer.id }, type: QueryTypes.SELECT
      });
      if (!share) throw new AppError(404, 'WISHLIST_SHARE_NOT_FOUND', 'Tautan wishlist tidak ditemukan');
      return { revoked: true };
    },

    async subscribeToStock(userId, productId) {
      const customer = await customerForUser(userId);
      const product = await activeProduct(productId);
      if (Number(product.stock) > 0) throw new AppError(409, 'PRODUCT_ALREADY_IN_STOCK', 'Produk masih tersedia');
      const [row] = await db.query(
        `INSERT INTO customer_stock_subscriptions (id, customer_id, product_id)
         VALUES (:id, :customerId, :productId)
         ON CONFLICT (customer_id, product_id) DO UPDATE
           SET active = true, notified_at = NULL, created_at = now()
         RETURNING id, product_id AS "productId", active, created_at AS "createdAt"`,
        { replacements: { id: randomUUID(), customerId: customer.id, productId }, type: QueryTypes.SELECT }
      );
      return { ...row, name: product.name, sku: product.sku };
    },

    async listStockSubscriptions(userId) {
      const customer = await customerForUser(userId);
      const rows = await db.query(
        `SELECT s.id, s.product_id AS "productId", p.name, p.sku, p.stock,
                s.notified_at AS "notifiedAt", s.created_at AS "createdAt"
         FROM customer_stock_subscriptions s JOIN products p ON p.id = s.product_id
         WHERE s.customer_id = :customerId AND s.active = true
         ORDER BY s.created_at DESC`,
        { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
      );
      for (const row of rows) {
        if (Number(row.stock) > 0 && !row.notifiedAt) {
          await db.query(
            `INSERT INTO user_notifications (id, user_id, category, title, body, data)
             VALUES (:id, :userId, 'stock', 'Produk tersedia kembali',
                     :body, CAST(:data AS jsonb))
             ON CONFLICT DO NOTHING`,
            {
              replacements: {
                id: randomUUID(), userId,
                body: `${row.name} (${row.sku}) sudah tersedia kembali.`,
                data: JSON.stringify({ productId: row.productId })
              }
            }
          );
          await db.query(
            `UPDATE customer_stock_subscriptions SET notified_at = now()
             WHERE id = :id AND notified_at IS NULL`,
            { replacements: { id: row.id } }
          );
          row.notifiedAt = new Date();
        } else if (Number(row.stock) === 0 && row.notifiedAt) {
          await db.query(
            `UPDATE customer_stock_subscriptions SET notified_at = NULL WHERE id = :id`,
            { replacements: { id: row.id } }
          );
          row.notifiedAt = null;
        }
        row.available = Number(row.stock) > 0;
      }
      return rows;
    },

    async cancelStockSubscription(userId, productId) {
      const customer = await customerForUser(userId);
      const [, metadata] = await db.query(
        `UPDATE customer_stock_subscriptions SET active = false
         WHERE customer_id = :customerId AND product_id = :productId AND active = true`,
        { replacements: { customerId: customer.id, productId } }
      );
      if (!metadata?.rowCount) throw new AppError(404, 'STOCK_SUBSCRIPTION_NOT_FOUND', 'Langganan stok tidak ditemukan');
      return { cancelled: true };
    },

    async recommendations(productId) {
      await activeProduct(productId);
      return db.query(
        `SELECT p.id, p.name, p.sku, p.category, p.sale_price AS "salePrice", p.stock,
                c.note
         FROM product_compatibilities c
         JOIN products p ON p.id = CASE WHEN c.product_id = :productId
                                       THEN c.compatible_product_id ELSE c.product_id END
         WHERE (c.product_id = :productId OR c.compatible_product_id = :productId)
           AND p.active = true
         ORDER BY p.stock > 0 DESC, p.name, p.id LIMIT 12`,
        { replacements: { productId }, type: QueryTypes.SELECT }
      );
    },

    async addCompatibility(adminId, { productId, compatibleProductId, note }) {
      await activeProduct(productId);
      await activeProduct(compatibleProductId);
      const [row] = await db.query(
        `INSERT INTO product_compatibilities (id, product_id, compatible_product_id, note, created_by)
         VALUES (:id, :productId, :compatibleProductId, :note, :adminId)
         ON CONFLICT (product_id, compatible_product_id) DO UPDATE SET note = EXCLUDED.note
         RETURNING id, product_id AS "productId", compatible_product_id AS "compatibleProductId", note`,
        { replacements: { id: randomUUID(), adminId, productId, compatibleProductId, note: note || null }, type: QueryTypes.SELECT }
      );
      return row;
    },

    async listMySurveys(userId) {
      const customer = await customerForUser(userId);
      return db.query(
        `SELECT s.id AS "saleId", s.created_at AS "saleDate", s.total,
                q.rating, q.reason, q.created_at AS "submittedAt"
         FROM sales s LEFT JOIN customer_sale_surveys q ON q.sale_id = s.id
         WHERE s.customer_id = :customerId AND s.status = 'done'
         ORDER BY s.created_at DESC LIMIT 100`,
        { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
      );
    },

    async submitSurvey(userId, { saleId, rating, reason }) {
      const customer = await customerForUser(userId);
      const [sale] = await db.query(
        `SELECT id FROM sales WHERE id = :saleId AND customer_id = :customerId AND status = 'done'`,
        { replacements: { saleId, customerId: customer.id }, type: QueryTypes.SELECT }
      );
      if (!sale) throw new AppError(404, 'SURVEY_SALE_NOT_FOUND', 'Transaksi selesai tidak ditemukan');
      const [existing] = await db.query(
        `SELECT id FROM customer_sale_surveys WHERE sale_id = :saleId`,
        { replacements: { saleId }, type: QueryTypes.SELECT }
      );
      if (existing) throw new AppError(409, 'SURVEY_ALREADY_SUBMITTED', 'Survei transaksi ini sudah dikirim');
      const [row] = await db.query(
        `INSERT INTO customer_sale_surveys (id, customer_id, sale_id, rating, reason)
         VALUES (:id, :customerId, :saleId, :rating, :reason)
         RETURNING id, sale_id AS "saleId", rating, reason, created_at AS "createdAt"`,
        { replacements: { id: randomUUID(), customerId: customer.id, saleId, rating, reason: reason || null }, type: QueryTypes.SELECT }
      );
      return row;
    }
  };
}

export const customerEngagementService = createCustomerEngagementService();
