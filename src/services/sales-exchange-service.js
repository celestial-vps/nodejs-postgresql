import { createHash, randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Sale, SaleExchange } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { fromCents, toCents } from '../utils/money.js';
import { createSale } from './sale-service.js';
import { createSalesReturnService } from './sales-return-service.js';

const returns = createSalesReturnService();
const canonicalize = (value) => Array.isArray(value)
  ? value.map(canonicalize)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
    : value;
const fingerprint = (sourceSaleId, input) => createHash('sha256')
  .update(JSON.stringify(canonicalize({ sourceSaleId, input })))
  .digest('hex');

export function createSalesExchangeService({
  db = sequelize,
  saleModel = Sale,
  exchangeModel = SaleExchange,
  returnService = returns,
  saleCreator = createSale
} = {}) {
  async function mapExchange(exchange, transaction) {
    const row = exchange.get ? exchange.get({ plain: true }) : exchange;
    const replacement = await saleModel.findByPk(row.replacementSaleId, {
      attributes: ['id', 'status', 'total'],
      transaction
    });
    return {
      id: row.id,
      sourceSaleId: row.sourceSaleId,
      returnId: row.saleReturnId,
      replacementSaleId: row.replacementSaleId,
      replacementStatus: replacement?.status ?? null,
      replacementTotal: replacement?.total ?? null,
      refundAmount: row.refundAmount,
      storeCreditUsed: row.storeCreditUsed,
      createdAt: row.createdAt
    };
  }

  return {
    async create({ sourceSaleId, input, actorId, idempotencyKey }) {
      const requestHash = fingerprint(sourceSaleId, input);
      const existing = await exchangeModel.findOne({ where: { idempotencyKey } });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pertukaran lain');
        }
        return mapExchange(existing);
      }

      try {
        return await db.transaction(async (transaction) => {
          const retry = await exchangeModel.findOne({
            where: { idempotencyKey },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (retry) {
            if (retry.requestHash !== requestHash) {
              throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pertukaran lain');
            }
            return mapExchange(retry, transaction);
          }

          const sourceSale = await saleModel.findByPk(sourceSaleId, {
            transaction,
            lock: { level: transaction.LOCK.UPDATE, of: saleModel }
          });
          if (!sourceSale || sourceSale.status !== 'done') {
            throw new AppError(404, 'SALE_NOT_EXCHANGEABLE', 'Transaksi selesai tidak ditemukan');
          }
          if (!sourceSale.customerId) {
            throw new AppError(409, 'EXCHANGE_CUSTOMER_REQUIRED', 'Pertukaran memerlukan pelanggan terdaftar untuk menyimpan store credit');
          }

          const saleReturn = await returnService.create({
            saleId: sourceSaleId,
            input: { ...input.return, refundPaymentMethod: 'store_credit' },
            actorId,
            idempotencyKey: `exchange-${idempotencyKey}-return`,
            transaction
          });
          const refundCents = toCents(String(saleReturn.refundAmount));

          const replacementSale = await saleCreator({
            input: {
              ...input.replacement,
              customerId: sourceSale.customerId,
              channel: 'in_store',
              applyOffers: input.replacement.applyOffers ?? true,
              discount: input.replacement.discount ?? { type: 'amount', value: '0' },
              paymentMethod: input.replacement.paymentMethod ?? 'cash',
              amountPaid: input.replacement.amountPaid ?? '0',
              storeCreditLimit: fromCents(refundCents)
            },
            userId: actorId,
            requester: { id: actorId, role: 'admin' },
            idempotencyKey: `exchange-${idempotencyKey}-sale`,
            transaction
          });

          const exchange = await exchangeModel.create({
            id: randomUUID(),
            sourceSaleId,
            saleReturnId: saleReturn.id,
            replacementSaleId: replacementSale.id,
            idempotencyKey,
            requestHash,
            refundAmount: fromCents(refundCents),
            storeCreditUsed: replacementSale.storeCreditAmount ?? '0.00',
            createdBy: actorId
          }, { transaction });
          return mapExchange(exchange, transaction);
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          const duplicate = await exchangeModel.findOne({ where: { idempotencyKey } });
          if (duplicate) {
            if (duplicate.requestHash !== requestHash) {
              throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pertukaran lain');
            }
            return mapExchange(duplicate);
          }
        }
        throw error;
      }
    }
  };
}

export const salesExchangeService = createSalesExchangeService();
