import { createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { fromCents, toCents } from '../utils/money.js';
import { createSale } from './sale-service.js';
import { createSalesReturnService } from './sales-return-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { SalesExchangeDataRepository } from '../repositories/sales-exchange-data-repository.js';
const dataRepository = new SalesExchangeDataRepository();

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
  db,
  saleModel = SalesExchangeDataRepository.models.Sale,
  exchangeModel = SalesExchangeDataRepository.models.SaleExchange,
  returnService = returns,
  saleCreator = createSale
} = {}) {
  const transactionManager = new TransactionManager(db);
  async function mapExchange(exchange, transaction) {
    const row = exchange.get ? exchange.get({ plain: true }) : exchange;
    const replacement = await dataRepository.mapExchangeSaleFindByPk(saleModel, row, transaction);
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
      const existing = await dataRepository.createSaleExchangeFindOne(exchangeModel, idempotencyKey);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pertukaran lain');
        }
        return mapExchange(existing);
      }

      try {
        return await transactionManager.run(async (transaction) => {
          const retry = await dataRepository.createSaleExchangeFindOne3(exchangeModel, idempotencyKey, transaction);
          if (retry) {
            if (retry.requestHash !== requestHash) {
              throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Kunci idempotensi sudah digunakan untuk pertukaran lain');
            }
            return mapExchange(retry, transaction);
          }

          const sourceSale = await dataRepository.createSaleFindByPk(saleModel, sourceSaleId, transaction);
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

          const exchange = await dataRepository.createSaleExchangeCreate(exchangeModel, sourceSaleId, saleReturn, replacementSale, idempotencyKey, requestHash, refundCents, actorId, transaction);
          return mapExchange(exchange, transaction);
        });
      } catch (error) {
        if (dataRepository.createCondition(error)) {
          const duplicate = await dataRepository.createSaleExchangeFindOne2(exchangeModel, idempotencyKey);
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
