import { config } from '../config/env.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { saleReceiptMapper } from '../mappers/sale-mapper.js';
import { AppError } from '../utils/errors.js';
import { transactions } from '../repositories/transaction-manager.js';
import { SaleReceiptDataRepository } from '../repositories/sale-receipt-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new SaleReceiptDataRepository();

const sales = new SaleRepository();

export async function resendSaleReceipt(saleId) {
  if (!config.smtp) throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Email struk belum dikonfigurasi');
  return transactions.run(async (transaction) => {
    const sale = await sales.findById(saleId, transaction, true);
    if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
    if (sale.status !== 'done') throw new AppError(409, 'SALE_NOT_COMPLETED', 'Struk hanya dapat dikirim ulang untuk transaksi yang berhasil');
    if (!sale.customerEmail) throw new AppError(409, 'RECEIPT_EMAIL_MISSING', 'Transaksi ini tidak memiliki alamat email struk');

    const { recipient, payload } = saleReceiptMapper(sale);
    let outbox = await dataRepository.resendSaleReceiptEmailOutboxFindOne(saleId, transaction);
    if (outbox?.status === 'sending' && outbox.leaseUntil && new Date(outbox.leaseUntil) > new Date()) {
      throw new AppError(409, 'RECEIPT_ALREADY_SENDING', 'Struk sedang dikirim');
    }
    if (!outbox) {
      outbox = await dataRepository.resendSaleReceiptEmailOutboxCreate(saleId, recipient, payload, transaction);
    } else {
      await records.update(outbox, {
        recipient,
        payload,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: new Date(),
        leaseUntil: null,
        lastError: null,
        sentAt: null
      }, { transaction });
    }
    return { saleId, status: 'queued' };
  });
}
