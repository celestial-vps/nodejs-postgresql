import { createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { ProductWarrantyDataRepository } from '../repositories/product-warranty-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ProductWarrantyDataRepository();

const transitions = {
  submitted: ['inspection', 'rejected'],
  inspection: ['repairing', 'rejected'],
  repairing: ['ready', 'rejected'],
  ready: ['repairing', 'completed'],
  completed: [],
  rejected: []
};

function requestHash(input) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

function mapClaim(claim) {
  const row = typeof claim.get === 'function' ? claim.get({ plain: true }) : claim;
  return {
    id: row.id,
    saleId: row.saleId,
    saleItemId: row.saleItemId,
    customerId: row.customerId,
    customerName: row.customer?.name ?? null,
    saleCreatedAt: row.sale?.createdAt ?? null,
    productName: row.saleItem?.productName ?? null,
    sku: row.saleItem?.sku ?? null,
    warrantyDays: row.saleItem?.warrantyDays ?? 0,
    quantity: row.quantity,
    issueDescription: row.issueDescription,
    status: row.status,
    resolutionNotes: row.resolutionNotes,
    resolvedAt: row.resolvedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    history: (row.history ?? []).map((event) => ({
      id: event.id,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      note: event.note,
      actorId: event.actorId,
      createdAt: event.createdAt
    }))
  };
}

export function createProductWarrantyService({
  db,
  customerModel = ProductWarrantyDataRepository.models.Customer,
  claimModel = ProductWarrantyDataRepository.models.ProductWarrantyClaim,
  eventModel = ProductWarrantyDataRepository.models.ProductWarrantyClaimEvent,
  saleModel = ProductWarrantyDataRepository.models.Sale,
  saleItemModel = ProductWarrantyDataRepository.models.SaleItem,
  clock = () => new Date()
} = {}) {
  const include = dataRepository.createProductWarrantyServiceCondition(saleModel, saleItemModel, customerModel, eventModel);

  async function getById(id, transaction) {
    return dataRepository.getByIdProductWarrantyClaimFindByPk(claimModel, id, include, transaction);
  }

  return {
    async createMine(userId, input, idempotencyKey) {
      const customer = await dataRepository.createMineCustomerFindOne(customerModel, userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const fingerprint = requestHash(input);
      const existing = await dataRepository.createMineProductWarrantyClaimFindOne(claimModel, idempotencyKey);
      if (existing) {
        if (existing.customerId !== customer.id || existing.requestHash !== fingerprint) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk klaim lain');
        }
        return mapClaim(await getById(existing.id));
      }

      try {
        return await new TransactionManager(db).run(async (transaction) => {
          const sale = await dataRepository.createMineSaleFindByPk(saleModel, input, transaction);
          if (!sale || sale.status !== 'done' || sale.customerId !== customer.id) {
            throw new AppError(404, 'WARRANTY_SALE_NOT_FOUND', 'Transaksi selesai milik pelanggan tidak ditemukan');
          }
          const saleItem = await dataRepository.createMineSaleItemFindOne(saleItemModel, input, sale, transaction);
          if (!saleItem) throw new AppError(400, 'WARRANTY_ITEM_NOT_IN_SALE', 'Produk tidak termasuk dalam transaksi');
          const warrantyDays = Number(saleItem.warrantyDays ?? 0);
          if (warrantyDays <= 0) {
            throw new AppError(409, 'PRODUCT_HAS_NO_WARRANTY', 'Produk ini tidak memiliki masa garansi');
          }
          const expiresAt = new Date(new Date(sale.createdAt).getTime() + warrantyDays * 86400000);
          if (clock() > expiresAt) throw new AppError(409, 'WARRANTY_EXPIRED', 'Masa garansi produk telah berakhir');

          const previousClaims = await dataRepository.createMineProductWarrantyClaimFindAll(claimModel, saleItem, transaction);
          const claimedQuantity = previousClaims.reduce((sum, claim) => sum + Number(claim.quantity), 0);
          if (claimedQuantity + input.quantity > Number(saleItem.quantity)) {
            throw new AppError(409, 'WARRANTY_QUANTITY_EXCEEDED', 'Jumlah klaim melebihi unit yang dibeli dan belum diklaim');
          }

          const claim = await dataRepository.createMineProductWarrantyClaimCreate(claimModel, sale, saleItem, customer, input, idempotencyKey, fingerprint, clock, transaction);
          await dataRepository.createMineProductWarrantyClaimEventCreate(eventModel, claim, userId, clock, transaction);
          return mapClaim(await getById(claim.id, transaction));
        });
      } catch (error) {
        if (dataRepository.createMineCondition(error)) {
          const duplicate = await dataRepository.createMineProductWarrantyClaimFindOne2(claimModel, idempotencyKey);
          if (duplicate) {
            if (duplicate.customerId === customer.id && duplicate.requestHash === fingerprint) {
              return mapClaim(await getById(duplicate.id));
            }
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk klaim lain');
          }
        }
        throw error;
      }
    },

    async listMine(userId, { page = 1, limit = 20 } = {}) {
      const customer = await dataRepository.listMineCustomerFindOne(customerModel, userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const result = await dataRepository.listMineProductWarrantyClaimFindAndCountAll(claimModel, customer, include, limit, page);
      return {
        data: result.rows.map(mapClaim),
        pagination: { page, limit, total: result.count }
      };
    },

    async listAll({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await dataRepository.listAllProductWarrantyClaimFindAndCountAll(claimModel, status, include, limit, page);
      return {
        data: result.rows.map(mapClaim),
        pagination: { page, limit, total: result.count }
      };
    },

    async updateStatus(id, input, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        const claim = await dataRepository.updateStatusProductWarrantyClaimFindByPk(claimModel, id, transaction);
        if (!claim) throw new AppError(404, 'WARRANTY_CLAIM_NOT_FOUND', 'Klaim garansi tidak ditemukan');
        if (!transitions[claim.status]?.includes(input.status)) {
          throw new AppError(409, 'INVALID_WARRANTY_TRANSITION', `Status ${claim.status} tidak dapat diubah menjadi ${input.status}`);
        }
        const fromStatus = claim.status;
        const resolvedAt = ['completed', 'rejected'].includes(input.status) ? clock() : null;
        await records.update(claim, {
          status: input.status,
          resolutionNotes: input.resolutionNotes ?? claim.resolutionNotes,
          resolvedAt,
          updatedBy: actorId
        }, { transaction });
        await dataRepository.updateStatusProductWarrantyClaimEventCreate2(eventModel, claim, fromStatus, input, actorId, clock, transaction);
        return mapClaim(await getById(claim.id, transaction));
      });
    }
  };
}

const defaultService = createProductWarrantyService();
export const createWarrantyClaim = (...args) => defaultService.createMine(...args);
export const listMyWarrantyClaims = (...args) => defaultService.listMine(...args);
export const listWarrantyClaims = (...args) => defaultService.listAll(...args);
export const updateWarrantyClaimStatus = (...args) => defaultService.updateStatus(...args);
