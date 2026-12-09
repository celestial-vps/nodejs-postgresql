import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  FulfillmentOrder,
  InventoryEvent,
  InventoryMovement,
  InventorySerial,
  PosTransactionReview,
  PosTransactionReviewEvent,
  Sale,
  SaleItem,
  SaleReturn,
  SaleReturnLine,
  SaleVoidRequest,
  User
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { createSalesReturn } from './sales-return-service.js';

const plain = (value) => value?.get ? value.get({ plain: true }) : value;
const highDiscountThreshold = 10;

function mapVoidRequest(value) {
  const row = plain(value);
  return {
    id: row.id,
    saleId: row.saleId,
    reason: row.reason,
    status: row.status,
    requestedBy: row.requestedBy,
    requesterName: row.requester?.name ?? null,
    decisionBy: row.decisionBy,
    deciderName: row.decider?.name ?? null,
    decisionNote: row.decisionNote,
    decisionAt: row.decisionAt,
    saleReturnId: row.saleReturnId,
    sale: row.sale ? { id: row.sale.id, status: row.sale.status, total: row.sale.total } : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function money(value) {
  return `Rp${Number(value).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function createPosRiskControlService({
  db = sequelize,
  models = {
    Sale,
    SaleItem,
    SaleReturn,
    SaleReturnLine,
    SaleVoidRequest,
    PosTransactionReview,
    PosTransactionReviewEvent,
    User,
    InventoryEvent,
    InventoryMovement,
    InventorySerial,
    FulfillmentOrder
  },
  returnService = { create: createSalesReturn }
} = {}) {
  async function loadSaleForVoid(saleId, transaction) {
    const sale = await models.Sale.findByPk(saleId, {
      include: [{ model: models.SaleItem, as: 'items' }],
      transaction,
      lock: transaction ? { level: transaction.LOCK.UPDATE, of: models.Sale } : undefined
    });
    if (!sale || sale.status !== 'done') {
      throw new AppError(409, 'SALE_NOT_VOIDABLE', 'Hanya transaksi selesai yang belum pernah diretur yang dapat diajukan untuk void');
    }
    if (sale.paymentMethod === 'on_account') {
      throw new AppError(409, 'SALE_VOID_CREDIT_UNSUPPORTED', 'Transaksi tempo harus diselesaikan melalui proses piutang, bukan void POS');
    }
    const priorReturn = await models.SaleReturn.findOne({
      where: { saleId },
      transaction,
      lock: transaction?.LOCK?.UPDATE
    });
    if (priorReturn) {
      throw new AppError(409, 'SALE_ALREADY_RETURNED', 'Transaksi yang sudah memiliki retur tidak dapat di-void');
    }
    const fulfillment = await models.FulfillmentOrder.findOne({
      where: { saleId },
      transaction,
      lock: transaction?.LOCK?.UPDATE
    });
    if (fulfillment && !['pending', 'cancelled'].includes(fulfillment.status)) {
      throw new AppError(409, 'SALE_FULFILLMENT_STARTED', 'Void tidak tersedia setelah proses pengiriman atau pengambilan dimulai');
    }
    return sale;
  }

  async function buildFullReturn(sale, transaction) {
    const event = await models.InventoryEvent.findOne({
      where: { eventType: 'sale', reference: sale.id },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const movements = event ? await models.InventoryMovement.findAll({
      where: { eventId: event.id, itemType: 'product' },
      include: [{ model: models.InventorySerial, as: 'serial', attributes: ['serialNumber'] }],
      transaction,
      lock: transaction.LOCK.UPDATE
    }) : [];
    const items = sale.items.map((item) => {
      const itemMovements = movements.filter((movement) => movement.productId === item.productId);
      const serialMovements = itemMovements.filter((movement) => movement.serialId);
      const itemSerials = serialMovements
        .map((movement) => movement.serial?.serialNumber)
        .filter(Boolean);
      if (serialMovements.length && itemSerials.length !== Number(item.quantity)) {
        throw new AppError(409, 'SALE_VOID_SERIAL_HISTORY_INCOMPLETE', 'Nomor seri transaksi tidak lengkap; void perlu ditinjau manual');
      }
      return {
        saleItemId: item.id,
        quantity: Number(item.quantity),
        restock: true,
        ...(itemSerials.length ? { serialNumbers: itemSerials } : {})
      };
    });
    return { reason: 'Void approved', items };
  }

  return {
    async requestSaleVoid({ saleId, reason, actor }) {
      if (typeof reason !== 'string' || reason.trim().length < 3) {
        throw new AppError(400, 'SALE_VOID_REASON_REQUIRED', 'Alasan void minimal 3 karakter');
      }
      return db.transaction(async (transaction) => {
        const sale = await loadSaleForVoid(saleId, transaction);
        if (actor.role !== 'admin' && sale.userId !== actor.id) {
          throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
        }
        const pending = await models.SaleVoidRequest.findOne({
          where: { saleId, status: 'pending' },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (pending) throw new AppError(409, 'SALE_VOID_ALREADY_PENDING', 'Transaksi ini sudah memiliki pengajuan void yang menunggu persetujuan');
        const request = await models.SaleVoidRequest.create({
          id: randomUUID(),
          saleId,
          reason: reason.trim(),
          status: 'pending',
          requestedBy: actor.id
        }, { transaction });
        return mapVoidRequest({
          ...plain(request),
          sale: { id: sale.id, status: sale.status, total: sale.total }
        });
      });
    },

    async listSaleVoidRequests({ page = 1, limit = 20, status = 'pending' } = {}) {
      const result = await models.SaleVoidRequest.findAndCountAll({
        ...(status === 'all' ? {} : { where: { status } }),
        include: [
          { model: models.Sale, as: 'sale', attributes: ['id', 'status', 'total'] },
          { model: models.User, as: 'requester', attributes: ['id', 'name'] },
          { model: models.User, as: 'decider', attributes: ['id', 'name'], required: false }
        ],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map(mapVoidRequest),
        pagination: { page, limit, total: result.count, totalPages: Math.ceil(result.count / limit) }
      };
    },

    async decideSaleVoid({ id, status, decisionNote, actorId }) {
      return db.transaction(async (transaction) => {
        const request = await models.SaleVoidRequest.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!request) throw new AppError(404, 'SALE_VOID_REQUEST_NOT_FOUND', 'Pengajuan void tidak ditemukan');
        if (request.status !== 'pending') {
          throw new AppError(409, 'SALE_VOID_ALREADY_DECIDED', 'Pengajuan void sudah diputuskan');
        }
        if (request.requestedBy === actorId) {
          throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'Pemohon tidak dapat memutuskan pengajuan void sendiri');
        }
        if (!decisionNote?.trim()) {
          throw new AppError(400, 'SALE_VOID_DECISION_NOTE_REQUIRED', 'Catatan keputusan wajib diisi');
        }

        let saleReturnId = null;
        if (status === 'approved') {
          const sale = await loadSaleForVoid(request.saleId, transaction);
          const returnInput = await buildFullReturn(sale, transaction);
          const saleReturn = await returnService.create({
            saleId: sale.id,
            input: { ...returnInput, reason: `Void: ${request.reason}` },
            actorId,
            idempotencyKey: `sale-void:${request.id}`,
            transaction
          });
          saleReturnId = saleReturn.id;
          const fulfillment = await models.FulfillmentOrder.findOne({
            where: { saleId: sale.id },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (fulfillment?.status === 'pending') {
            await fulfillment.update({ status: 'cancelled' }, { transaction });
          }
          await sale.update({ status: 'voided' }, { transaction });
        } else if (status !== 'rejected') {
          throw new AppError(400, 'INVALID_SALE_VOID_DECISION', 'Keputusan void tidak valid');
        }

        await request.update({
          status,
          decisionBy: actorId,
          decisionNote: decisionNote.trim(),
          decisionAt: new Date(),
          saleReturnId
        }, { transaction });
        return mapVoidRequest(request);
      });
    },

    async listAnomalies({ page = 1, limit = 20, status = 'open' } = {}) {
      const [returns, voidRequests, sales] = await Promise.all([
        models.SaleReturn.findAll({
          include: [{ model: models.Sale, as: 'sale', attributes: ['id', 'total'] }],
          order: [['createdAt', 'DESC']],
          limit: 500
        }),
        models.SaleVoidRequest.findAll({
          include: [{ model: models.Sale, as: 'sale', attributes: ['id', 'total'] }],
          order: [['createdAt', 'DESC']],
          limit: 500
        }),
        models.Sale.findAll({
          where: { status: 'done', discountAmount: { [Op.gt]: 0 } },
          attributes: [
            'id', 'userId', 'subtotal', 'discountAmount', 'discountType', 'discountValue',
            'promotionId', 'couponCode', 'createdAt'
          ],
          order: [['createdAt', 'DESC']],
          limit: 1000
        })
      ]);

      const entries = [
        ...returns.map((value) => {
          const row = plain(value);
          const total = Number(row.sale?.total ?? row.refundAmount);
          const refundPercent = total > 0 ? Number(row.refundAmount) / total * 100 : 0;
          return {
            eventType: 'refund',
            eventId: row.id,
            saleId: row.saleId,
            amount: row.refundAmount,
            reason: row.reason,
            occurredAt: row.createdAt,
            explanation: `Refund ${money(row.refundAmount)} atau ${refundPercent.toFixed(1)}% dari total transaksi (${money(total)}); alasan tercatat: ${row.reason}.`
          };
        }),
        ...voidRequests.map((value) => {
          const row = plain(value);
          return {
            eventType: 'void',
            eventId: row.id,
            saleId: row.saleId,
            amount: row.sale?.total ?? null,
            reason: row.reason,
            status: row.status,
            occurredAt: row.createdAt,
            explanation: `Pengajuan void berstatus ${row.status}; nilai transaksi ${money(row.sale?.total ?? 0)}; alasan pemohon: ${row.reason}${row.decisionNote ? `; catatan keputusan: ${row.decisionNote}` : ''}.`
          };
        }),
        ...sales.map(plain).flatMap((row) => {
          const subtotal = Number(row.subtotal);
          const discount = Number(row.discountAmount);
          const discountPercent = subtotal > 0 ? discount / subtotal * 100 : 0;
          if (discountPercent < highDiscountThreshold) return [];
          const source = row.couponCode ? `kupon ${row.couponCode}`
            : row.promotionId ? `promosi ${row.promotionId}`
              : `diskon ${row.discountType} ${row.discountValue}`;
          return [{
            eventType: 'discount',
            eventId: row.id,
            saleId: row.id,
            amount: row.discountAmount,
            reason: null,
            occurredAt: row.createdAt,
            explanation: `Diskon ${money(discount)} dari subtotal ${money(subtotal)} = ${discountPercent.toFixed(1)}%, melewati ambang review ${highDiscountThreshold}%; sumber transaksi: ${source}.`
          }];
        })
      ];
      const reviewRows = entries.length ? await models.PosTransactionReview.findAll({
        where: {
          [Op.or]: entries.map((entry) => ({ eventType: entry.eventType, eventId: entry.eventId }))
        }
      }) : [];
      const reviewsByKey = new Map(reviewRows.map((value) => {
        const row = plain(value);
        return [`${row.eventType}:${row.eventId}`, row];
      }));
      const data = entries.map((entry) => {
        const review = reviewsByKey.get(`${entry.eventType}:${entry.eventId}`);
        return {
          ...entry,
          reviewStatus: review?.status ?? 'open',
          reviewNote: review?.note ?? null,
          reviewedBy: review?.reviewedBy ?? null,
          reviewedAt: review?.reviewedAt ?? null
        };
      }).filter((entry) => status === 'all' || entry.reviewStatus === status)
        .sort((left, right) => new Date(right.occurredAt) - new Date(left.occurredAt));
      const offset = (page - 1) * limit;
      return {
        data: data.slice(offset, offset + limit),
        pagination: { page, limit, total: data.length, totalPages: Math.ceil(data.length / limit) }
      };
    },

    async reviewAnomaly({ eventType, eventId, status, note, actorId }) {
      if (!note?.trim()) throw new AppError(400, 'ANOMALY_REVIEW_NOTE_REQUIRED', 'Catatan review wajib diisi');
      const sourceModel = {
        refund: models.SaleReturn,
        void: models.SaleVoidRequest,
        discount: models.Sale
      }[eventType];
      if (!sourceModel || !['open', 'reviewed'].includes(status)) {
        throw new AppError(400, 'INVALID_ANOMALY_REVIEW', 'Jenis atau status review transaksi tidak valid');
      }
      return db.transaction(async (transaction) => {
        const source = await sourceModel.findByPk(eventId, { transaction, lock: transaction.LOCK.SHARE });
        if (!source) throw new AppError(404, 'TRANSACTION_ANOMALY_NOT_FOUND', 'Peristiwa transaksi tidak ditemukan');
        let review = await models.PosTransactionReview.findOne({
          where: { eventType, eventId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (review) {
          await review.update({
            status,
            note: note.trim(),
            reviewedBy: status === 'reviewed' ? actorId : null,
            reviewedAt: status === 'reviewed' ? new Date() : null
          }, { transaction });
        } else {
          review = await models.PosTransactionReview.create({
            id: randomUUID(),
            eventType,
            eventId,
            status,
            note: note.trim(),
            reviewedBy: status === 'reviewed' ? actorId : null,
            reviewedAt: status === 'reviewed' ? new Date() : null
          }, { transaction });
        }
        await models.PosTransactionReviewEvent.create({
          id: randomUUID(),
          reviewId: review.id,
          status,
          note: note.trim(),
          actorId
        }, { transaction });
        return {
          eventType: review.eventType,
          eventId: review.eventId,
          status: review.status,
          note: review.note,
          reviewedBy: review.reviewedBy,
          reviewedAt: review.reviewedAt
        };
      });
    }
  };
}

export const posRiskControlService = createPosRiskControlService();
