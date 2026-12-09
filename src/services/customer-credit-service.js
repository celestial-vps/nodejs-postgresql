import { Op } from 'sequelize';
import { AccountingOpenItem } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { toCents } from '../utils/money.js';

export async function assertCustomerCreditAvailable(
  customer,
  amount,
  transaction,
  { requireConfiguredLimit = false } = {}
) {
  const creditLimit = customer.creditLimit == null ? null : toCents(String(customer.creditLimit));
  if (creditLimit === null) {
    if (requireConfiguredLimit) {
      throw new AppError(409, 'CUSTOMER_CREDIT_NOT_ENABLED', 'Atur plafon kredit pelanggan sebelum memakai pembayaran tempo');
    }
    return { outstanding: 0, available: null };
  }
  if (creditLimit <= 0) {
    throw new AppError(409, 'CUSTOMER_CREDIT_DISABLED', 'Pelanggan tidak memiliki plafon kredit aktif');
  }

  const openItems = await AccountingOpenItem.findAll({
    where: {
      customerId: customer.id,
      kind: 'receivable',
      status: { [Op.in]: ['open', 'partial'] }
    },
    attributes: ['total', 'settledAmount'],
    transaction
  });
  const outstanding = openItems.reduce(
    (sum, item) => sum + toCents(String(item.total)) - toCents(String(item.settledAmount)),
    0
  );
  const requested = toCents(String(amount));
  if (outstanding + requested > creditLimit) {
    throw new AppError(409, 'CUSTOMER_CREDIT_LIMIT_EXCEEDED', 'Transaksi melebihi plafon kredit pelanggan');
  }
  return { outstanding, available: creditLimit - outstanding };
}
