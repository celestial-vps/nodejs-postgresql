import { createHash, randomUUID } from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer,
  ProductWarrantyClaim,
  ProductWarrantyClaimEvent,
  Sale,
  SaleItem
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  db = sequelize,
  customerModel = Customer,
  claimModel = ProductWarrantyClaim,
  eventModel = ProductWarrantyClaimEvent,
  saleModel = Sale,
  saleItemModel = SaleItem,
  clock = () => new Date()
} = {}) {
  const include = [
    { model: saleModel, as: 'sale', attributes: ['id', 'createdAt'] },
    { model: saleItemModel, as: 'saleItem', attributes: ['productName', 'sku', 'warrantyDays'] },
    { model: customerModel, as: 'customer', attributes: ['id', 'name'] },
    { model: eventModel, as: 'history', separate: true, order: [['createdAt', 'ASC'], ['id', 'ASC']] }
  ];

  async function getById(id, transaction) {
    return claimModel.findByPk(id, { include, transaction });
  }

  return {
    async createMine(userId, input, idempotencyKey) {
      const customer = await customerModel.findOne({ where: { userId, active: true } });
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const fingerprint = requestHash(input);
      const existing = await claimModel.findOne({ where: { idempotencyKey } });
      if (existing) {
        if (existing.customerId !== customer.id || existing.requestHash !== fingerprint) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk klaim lain');
        }
        return mapClaim(await getById(existing.id));
      }

      try {
        return await db.transaction(async (transaction) => {
          const sale = await saleModel.findByPk(input.saleId, {
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
          if (!sale || sale.status !== 'done' || sale.customerId !== customer.id) {
            throw new AppError(404, 'WARRANTY_SALE_NOT_FOUND', 'Transaksi selesai milik pelanggan tidak ditemukan');
          }
          const saleItem = await saleItemModel.findOne({
            where: { id: input.saleItemId, saleId: sale.id },
            transaction
          });
          if (!saleItem) throw new AppError(400, 'WARRANTY_ITEM_NOT_IN_SALE', 'Produk tidak termasuk dalam transaksi');
          const warrantyDays = Number(saleItem.warrantyDays ?? 0);
          if (warrantyDays <= 0) {
            throw new AppError(409, 'PRODUCT_HAS_NO_WARRANTY', 'Produk ini tidak memiliki masa garansi');
          }
          const expiresAt = new Date(new Date(sale.createdAt).getTime() + warrantyDays * 86400000);
          if (clock() > expiresAt) throw new AppError(409, 'WARRANTY_EXPIRED', 'Masa garansi produk telah berakhir');

          const previousClaims = await claimModel.findAll({
            where: { saleItemId: saleItem.id, status: { [Op.ne]: 'rejected' } },
            attributes: ['quantity'],
            transaction
          });
          const claimedQuantity = previousClaims.reduce((sum, claim) => sum + Number(claim.quantity), 0);
          if (claimedQuantity + input.quantity > Number(saleItem.quantity)) {
            throw new AppError(409, 'WARRANTY_QUANTITY_EXCEEDED', 'Jumlah klaim melebihi unit yang dibeli dan belum diklaim');
          }

          const claim = await claimModel.create({
            id: randomUUID(),
            saleId: sale.id,
            saleItemId: saleItem.id,
            customerId: customer.id,
            quantity: input.quantity,
            idempotencyKey,
            requestHash: fingerprint,
            issueDescription: input.issueDescription,
            status: 'submitted',
            createdAt: clock(),
            updatedAt: clock()
          }, { transaction });
          await eventModel.create({
            id: randomUUID(),
            claimId: claim.id,
            fromStatus: null,
            toStatus: 'submitted',
            note: null,
            actorId: userId,
            createdAt: clock()
          }, { transaction });
          return mapClaim(await getById(claim.id, transaction));
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const duplicate = await claimModel.findOne({ where: { idempotencyKey } });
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
      const customer = await customerModel.findOne({ where: { userId, active: true } });
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const result = await claimModel.findAndCountAll({
        where: { customerId: customer.id },
        include,
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(mapClaim),
        pagination: { page, limit, total: result.count }
      };
    },

    async listAll({ page = 1, limit = 20, status = 'all' } = {}) {
      const result = await claimModel.findAndCountAll({
        where: status === 'all' ? {} : { status },
        include,
        order: [['createdAt', 'ASC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(mapClaim),
        pagination: { page, limit, total: result.count }
      };
    },

    async updateStatus(id, input, actorId) {
      return db.transaction(async (transaction) => {
        const claim = await claimModel.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: claimModel }
        });
        if (!claim) throw new AppError(404, 'WARRANTY_CLAIM_NOT_FOUND', 'Klaim garansi tidak ditemukan');
        if (!transitions[claim.status]?.includes(input.status)) {
          throw new AppError(409, 'INVALID_WARRANTY_TRANSITION', `Status ${claim.status} tidak dapat diubah menjadi ${input.status}`);
        }
        const fromStatus = claim.status;
        const resolvedAt = ['completed', 'rejected'].includes(input.status) ? clock() : null;
        await claim.update({
          status: input.status,
          resolutionNotes: input.resolutionNotes ?? claim.resolutionNotes,
          resolvedAt,
          updatedBy: actorId
        }, { transaction });
        await eventModel.create({
          id: randomUUID(),
          claimId: claim.id,
          fromStatus,
          toStatus: input.status,
          note: input.resolutionNotes ?? null,
          actorId,
          createdAt: clock()
        }, { transaction });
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
