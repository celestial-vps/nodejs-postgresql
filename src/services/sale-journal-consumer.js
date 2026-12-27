import { TransactionManager } from '../repositories/transaction-manager.js';
import { SaleRepository } from '../repositories/sale-repository.js';
import { postSaleJournal } from './accounting-service.js';
import { NonRetryableMessageError } from './kafka-dead-letter.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Handles `pos.order.completed`: posts the sale's journal (cash/bank, revenue, tax, tips, COGS).
 *
 * Idempotent: `postSaleJournal` returns the existing journal for the sale, and accounting_journals has a unique
 * (source_type, source_id) index, so redelivery or a DLT replay never creates a second journal.
 * Business errors such as ACCOUNTING_PERIOD_CLOSED are retried by the caller and then dead-lettered for review.
 *
 * @param {object} [options]
 * @param {{ run: Function }} [options.transactions]
 * @param {{ findById: Function }} [options.saleRepository]
 * @param {(sale: object, transaction: unknown) => Promise<unknown>} [options.accountingPoster]
 */
export function createSaleJournalHandler({
  transactions = new TransactionManager(),
  saleRepository = new SaleRepository(),
  accountingPoster = postSaleJournal
} = {}) {
  return async function handleSaleCompleted(rawValue) {
    let event;
    try {
      event = JSON.parse(String(rawValue));
    } catch (error) {
      throw new NonRetryableMessageError('Sale completed event is not valid JSON', { cause: error });
    }
    if (!UUID.test(String(event?.saleId ?? ''))) {
      throw new NonRetryableMessageError('Sale completed event has no valid saleId');
    }
    return transactions.run(async (transaction) => {
      const sale = await saleRepository.findById(event.saleId, transaction);
      if (!sale) throw new NonRetryableMessageError(`Sale ${event.saleId} not found`);
      // Only settled sales have a journal; anything else means the event is stale.
      if (sale.status !== 'done') return { status: 'skipped', reason: `sale is ${sale.status}` };
      await accountingPoster(sale, transaction);
      return { status: 'posted' };
    });
  };
}
