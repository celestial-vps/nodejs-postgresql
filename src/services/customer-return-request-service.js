import { createHash, randomUUID } from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Customer,
  CustomerReturnRequest,
  InventoryWarehouse,
  Sale,
  SaleItem,
  SaleReturnLine,
  UserNotification
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { createSalesReturnService } from './sales-return-service.js';

const returns = createSalesReturnService();
const canonicalize = (value) => Array.isArray(value)
  ? value.map(canonicalize)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
    : value;
const requestFingerprint = (value) => createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');

function mapRequest(request) {
  const row = request.get({ plain: true });
  return {
    id: row.id,
    saleId: row.saleId,
    customerId: row.customerId,
    requestData: row.requestData,
    status: row.status,
    decisionNote: row.decisionNote,
    decisionAt: row.decisionAt,
    saleReturnId: row.saleReturnId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function createCustomerReturnRequestService({
  db = sequelize,
  requestModel = CustomerReturnRequest,
  customerModel = Customer,
  saleModel = Sale,
  saleItemModel = SaleItem,
  returnLineModel = SaleReturnLine,
  notificationModel = UserNotification,
  returnService = returns,
  clock = () => new Date()
} = {}) {
  return {
    async createMine(userId, saleId, input, idempotencyKey) {
      const customer = await customerModel.findOne({ where: { userId, active: true } });
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const requestHash = requestFingerprint({ saleId, input });
      const existing = await requestModel.findOne({ where: { idempotencyKey } });
      if (existing) {
        if (existing.requestedBy !== userId ||
            requestFingerprint({ saleId: existing.saleId, input: existing.requestData }) !== requestHash) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pengajuan lain');
        }
        return mapRequest(existing);
      }
      try {
        return await db.transaction(async (transaction) => {
          const sale = await saleModel.findByPk(saleId, {
            include: [{ model: saleItemModel, as: 'items' }],
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
          if (!sale || sale.status !== 'done' || sale.customerId !== customer.id) {
            throw new AppError(404, 'SALE_NOT_RETURNABLE', 'Transaksi milik pelanggan tidak ditemukan atau belum selesai');
          }
          const existingPending = await requestModel.findOne({
            where: { saleId, status: 'pending' },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (existingPending) {
            throw new AppError(409, 'RETURN_REQUEST_PENDING', 'Sudah ada pengajuan retur yang menunggu untuk transaksi ini');
          }

          const itemsById = new Map(sale.items.map((item) => [item.id, item]));
          const itemIds = input.items.map((line) => line.saleItemId);
          const previousLines = await returnLineModel.findAll({
            where: { saleItemId: { [Op.in]: itemIds } },
            transaction
          });
          const returnedByItem = new Map();
          for (const line of previousLines) {
            returnedByItem.set(line.saleItemId, (returnedByItem.get(line.saleItemId) ?? 0) + Number(line.quantity));
          }
          const returnableSale = await returnService.getReturnableSale(saleId);
          for (const line of input.items) {
            const saleItem = itemsById.get(line.saleItemId);
            if (!saleItem) throw new AppError(400, 'INVALID_RETURN_ITEM', 'Barang tidak termasuk dalam transaksi ini');
            const alreadyReturned = returnedByItem.get(line.saleItemId) ?? 0;
            if (line.quantity > Number(saleItem.quantity) - alreadyReturned) {
              throw new AppError(409, 'RETURN_QUANTITY_EXCEEDED', `Jumlah retur ${saleItem.productName} melebihi sisa yang dapat diretur`);
            }
            const returnableItem = returnableSale.items.find((item) => item.id === line.saleItemId);
            if (returnableItem?.requiresSerials && (
              line.serialNumbers?.length !== line.quantity ||
              line.serialNumbers.some((serial) => !returnableItem.returnableSerialNumbers.includes(serial)) ||
              new Set(line.serialNumbers).size !== line.serialNumbers.length
            )) {
              throw new AppError(400, 'RETURN_SERIALS_REQUIRED', `Pilih nomor seri yang tersedia untuk ${saleItem.productName}`);
            }
            if (!returnableItem?.requiresSerials && line.serialNumbers?.length) {
              throw new AppError(400, 'RETURN_SERIALS_NOT_ALLOWED', 'Penjualan ini tidak menggunakan nomor seri');
            }
          }
          const request = await requestModel.create({
            id: randomUUID(),
            saleId,
            customerId: customer.id,
            requestedBy: userId,
            idempotencyKey,
            requestData: input,
            status: 'pending'
          }, { transaction });
          return mapRequest(request);
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const duplicate = await requestModel.findOne({ where: { idempotencyKey } });
          if (duplicate) {
            if (duplicate.requestedBy === userId &&
                requestFingerprint({ saleId: duplicate.saleId, input: duplicate.requestData }) === requestHash) {
              return mapRequest(duplicate);
            }
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pengajuan lain');
          }
          throw new AppError(409, 'RETURN_REQUEST_PENDING', 'Pengajuan retur duplikat atau sudah menunggu peninjauan');
        }
        throw error;
      }
    },

    async listMine(userId, { page = 1, limit = 20, status = 'all' } = {}) {
      const customer = await customerModel.findOne({ where: { userId, active: true } });
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
      const result = await requestModel.findAndCountAll({
        where: { customerId: customer.id, ...(status === 'all' ? {} : { status }) },
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
      return {
        data: result.rows.map(mapRequest),
        pagination: { page, limit, total: result.count }
      };
    },

    async listAll({ page = 1, limit = 20, status = 'all' } = {}, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return { data: [], pagination: { page, limit, total: 0 } };
      const warehouseIds = Array.isArray(branchIds)
        ? (await InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] })).map((row) => row.id)
        : null;
      const saleIds = Array.isArray(branchIds) ? (await saleModel.findAll({
        where: { warehouseId: { [Op.in]: warehouseIds } }, attributes: ['id']
      })).map((sale) => sale.id) : null;
      const result = await requestModel.findAndCountAll({
        where: { ...(status === 'all' ? {} : { status }), ...(Array.isArray(branchIds) ? { saleId: { [Op.in]: saleIds } } : {}) },
        order: [['createdAt', 'ASC'], ['id', 'ASC']],
        limit,
        offset: (page - 1) * limit
      });
      return {
        data: result.rows.map(mapRequest),
        pagination: { page, limit, total: result.count }
      };
    },

    async review(requestId, { status, decisionNote = null }, actorId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const request = await requestModel.findByPk(requestId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!request) throw new AppError(404, 'RETURN_REQUEST_NOT_FOUND', 'Pengajuan retur tidak ditemukan');
        if (Array.isArray(branchIds)) {
          const sale = await saleModel.findByPk(request.saleId, {
            include: [{ model: InventoryWarehouse, as: 'warehouse', attributes: ['id', 'branchId'], required: false }],
            transaction
          });
          if (!sale || !branchIds.some((id) => String(id).toLowerCase() === String(sale.warehouse?.branchId).toLowerCase())) {
            throw new AppError(404, 'RETURN_REQUEST_NOT_FOUND', 'Pengajuan retur tidak ditemukan');
          }
        }
        if (request.status !== 'pending') {
          throw new AppError(409, 'RETURN_REQUEST_ALREADY_REVIEWED', 'Pengajuan retur sudah ditinjau');
        }
        let saleReturn = null;
        if (status === 'approved') {
          saleReturn = await returnService.create({
            saleId: request.saleId,
            input: request.requestData,
            actorId,
            idempotencyKey: `customer-return-${request.id}`,
            transaction
          });
        }
        await request.update({
          status,
          decisionBy: actorId,
          decisionNote,
          decisionAt: clock(),
          saleReturnId: saleReturn?.id ?? null
        }, { transaction });
        await notificationModel.create({
          userId: request.requestedBy,
          category: 'order',
          title: status === 'approved' ? 'Pengajuan retur disetujui' : 'Pengajuan retur ditolak',
          body: status === 'approved'
            ? `Pengajuan retur untuk transaksi ${request.saleId} telah diproses.`
            : `Pengajuan retur untuk transaksi ${request.saleId} ditolak.`,
          data: { returnRequestId: request.id, saleId: request.saleId, status, saleReturnId: saleReturn?.id ?? null }
        }, { transaction });
        return mapRequest(request);
      });
    }
  };
}

export const customerReturnRequestService = createCustomerReturnRequestService();
