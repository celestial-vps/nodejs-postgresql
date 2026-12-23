import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { ProductCompatibilityRepository } from '../repositories/product-compatibility-repository.js';
import { CustomerEngagementRepository } from '../repositories/customer-engagement-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const pairDto = (pair) => ({ id: pair.id, productId: pair.productId, compatibleProductId: pair.compatibleProductId, note: pair.note ?? null });

export function createCustomerEngagementService(db, { compatibilityRepository = new ProductCompatibilityRepository() } = {}) {
  const sqlRepository = new CustomerEngagementRepository(db);
  const transactionManager = new TransactionManager(db);
  async function customerForUser(userId) {
    const [customer] = await sqlRepository.customerForUser({ userId });
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  async function activeProduct(productId) {
    const [product] = await sqlRepository.activeProduct({ productId });
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    return product;
  }

  return {
    async listWishlist(userId) {
      const customer = await customerForUser(userId);
      return sqlRepository.listWishlist({ customerId: customer.id });
    },

    async addWishlist(userId, productId) {
      const customer = await customerForUser(userId);
      const product = await activeProduct(productId);
      const [row] = await sqlRepository.addWishlist({ id: randomUUID(), customerId: customer.id, productId, price: product.salePrice });
      return { ...row, name: product.name, sku: product.sku, currentPrice: product.salePrice, stock: product.stock };
    },

    async removeWishlist(userId, productId) {
      const customer = await customerForUser(userId);
      const [, metadata] = await sqlRepository.removeWishlist({ customerId: customer.id, productId });
      if (!metadata?.rowCount) throw new AppError(404, 'WISHLIST_ITEM_NOT_FOUND', 'Produk tidak ada di wishlist');
      return { removed: true };
    },

    async createWishlistShare(userId) {
      const customer = await customerForUser(userId);
      const [count] = await sqlRepository.createWishlistShareCustomerWishlists({ customerId: customer.id });
      if (!count?.count) throw new AppError(409, 'WISHLIST_EMPTY', 'Tambahkan produk ke wishlist sebelum membagikannya');
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [share] = await sqlRepository.createWishlistShareInsertCustomerWishlistShares({ id: randomUUID(), customerId: customer.id, tokenHash });
      return { ...share, token };
    },

    async getSharedWishlist(token) {
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [share] = await sqlRepository.getSharedWishlistCustomerWishlistShares({ tokenHash });
      if (!share) throw new AppError(404, 'WISHLIST_SHARE_NOT_FOUND', 'Tautan wishlist tidak berlaku atau sudah kedaluwarsa');
      const items = await sqlRepository.getSharedWishlistCustomerWishlistShares2({ id: share.id });
      return { expiresAt: share.expiresAt, items };
    },

    async revokeWishlistShare(userId, id) {
      const customer = await customerForUser(userId);
      const [share] = await sqlRepository.revokeWishlistShare({ id, customerId: customer.id });
      if (!share) throw new AppError(404, 'WISHLIST_SHARE_NOT_FOUND', 'Tautan wishlist tidak ditemukan');
      return { revoked: true };
    },

    async subscribeToStock(userId, productId) {
      const customer = await customerForUser(userId);
      const product = await activeProduct(productId);
      if (Number(product.stock) > 0) throw new AppError(409, 'PRODUCT_ALREADY_IN_STOCK', 'Produk masih tersedia');
      const [row] = await sqlRepository.subscribeToStock({ id: randomUUID(), customerId: customer.id, productId });
      return { ...row, name: product.name, sku: product.sku };
    },

    async listStockSubscriptions(userId) { return transactionManager.run(async (transaction) => {
      const customer = await customerForUser(userId);
      const rows = await sqlRepository.listStockSubscriptions({ customerId: customer.id }, transaction);
      for (const row of rows) {
        if (Number(row.stock) > 0 && !row.notifiedAt) {
          await sqlRepository.statementInsertUserNotifications({
                id: randomUUID(), userId,
                body: `${row.name} (${row.sku}) sudah tersedia kembali.`,
                data: JSON.stringify({ productId: row.productId })
              }, transaction);
          await sqlRepository.statementUpdateCustomerStockSubscriptions({ id: row.id }, transaction);
          row.notifiedAt = new Date();
        } else if (Number(row.stock) === 0 && row.notifiedAt) {
          await sqlRepository.statementUpdateCustomerStockSubscriptions2({ id: row.id }, transaction);
          row.notifiedAt = null;
        }
        row.available = Number(row.stock) > 0;
      }
      return rows;
    }); },

    async cancelStockSubscription(userId, productId) {
      const customer = await customerForUser(userId);
      const [, metadata] = await sqlRepository.cancelStockSubscription({ customerId: customer.id, productId });
      if (!metadata?.rowCount) throw new AppError(404, 'STOCK_SUBSCRIPTION_NOT_FOUND', 'Langganan stok tidak ditemukan');
      return { cancelled: true };
    },

    async recommendations(productId) {
      await activeProduct(productId);
      return sqlRepository.recommendations({ productId });
    },

    /** Admin view: every pair that involves the product, whichever side it was recorded on. */
    listCompatibilities(productId) {
      return compatibilityRepository.listForProduct(productId);
    },
    async removeCompatibility(id) {
      if (!(await compatibilityRepository.remove(id))) {
        throw new AppError(404, 'COMPATIBILITY_NOT_FOUND', 'Pasangan kompatibilitas tidak ditemukan');
      }
      return { deleted: true };
    },
    async addCompatibility(adminId, { productId, compatibleProductId, note }) {
      await activeProduct(productId);
      await activeProduct(compatibleProductId);
      const pairNote = note || null;
      // Compatibility is symmetric but the unique index covers one direction, so an existing pair in
      // either direction is updated instead of adding a mirrored duplicate.
      const existing = await compatibilityRepository.findPair(productId, compatibleProductId);
      if (existing) return pairDto(await compatibilityRepository.updateNote(existing.id, pairNote));
      try {
        return pairDto(await compatibilityRepository.create({ productId, compatibleProductId, note: pairNote, createdBy: adminId }));
      } catch (error) {
        // Another request created the same pair first.
        if (error?.name !== 'SequelizeUniqueConstraintError') throw error;
        const created = await compatibilityRepository.findPair(productId, compatibleProductId);
        return pairDto(await compatibilityRepository.updateNote(created.id, pairNote));
      }
    },

    async listMySurveys(userId) {
      const customer = await customerForUser(userId);
      return sqlRepository.listMySurveys({ customerId: customer.id });
    },

    async submitSurvey(userId, { saleId, rating, reason }) {
      const customer = await customerForUser(userId);
      const [sale] = await sqlRepository.submitSurveySales({ saleId, customerId: customer.id });
      if (!sale) throw new AppError(404, 'SURVEY_SALE_NOT_FOUND', 'Transaksi selesai tidak ditemukan');
      const [existing] = await sqlRepository.submitSurveyCustomerSaleSurveys({ saleId });
      if (existing) throw new AppError(409, 'SURVEY_ALREADY_SUBMITTED', 'Survei transaksi ini sudah dikirim');
      const [row] = await sqlRepository.submitSurveyInsertCustomerSaleSurveys({ id: randomUUID(), customerId: customer.id, saleId, rating, reason: reason || null });
      return row;
    }
  };
}

export const customerEngagementService = createCustomerEngagementService();
