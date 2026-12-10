import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { EmailOutbox } from '../config/models.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { saleReceiptMapper } from '../mappers/sale-mapper.js';
import { AppError } from '../utils/errors.js';

const sales = new SaleRepository();

export async function resendSaleReceipt(saleId) {
  if (!config.smtp) throw new AppError(503, 'EMAIL_NOT_CONFIGURED', 'Email struk belum dikonfigurasi');
  return sequelize.transaction(async (transaction) => {
    const sale = await sales.findById(saleId, transaction, true);
    if (!sale) throw new AppError(404, 'SALE_NOT_FOUND', 'Transaksi tidak ditemukan');
    if (sale.status !== 'done') throw new AppError(409, 'SALE_NOT_COMPLETED', 'Struk hanya dapat dikirim ulang untuk transaksi yang berhasil');
    if (!sale.customerEmail) throw new AppError(409, 'RECEIPT_EMAIL_MISSING', 'Transaksi ini tidak memiliki alamat email struk');

    const { recipient, payload } = saleReceiptMapper(sale);
    let outbox = await EmailOutbox.findOne({ where: { saleId }, transaction, lock: transaction.LOCK.UPDATE });
    if (outbox?.status === 'sending' && outbox.leaseUntil && new Date(outbox.leaseUntil) > new Date()) {
      throw new AppError(409, 'RECEIPT_ALREADY_SENDING', 'Struk sedang dikirim');
    }
    if (!outbox) {
      outbox = await EmailOutbox.create({ saleId, recipient, payload }, { transaction });
    } else {
      await outbox.update({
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
