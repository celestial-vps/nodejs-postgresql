import { SaleRepository } from '../repositories/sale-repository.js';
import { AppError } from '../utils/errors.js';
import { localMidnightToUtc } from '../utils/time-zone.js';

const sales = new SaleRepository();

export async function getReport({ period, date, timeZone = 'UTC', branchIds = null }) {
  const dateValidation = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(dateValidation.getTime()) || dateValidation.toISOString().slice(0, 10) !== date) {
    throw new AppError(400, 'INVALID_DATE', 'date must be a valid ISO calendar date');
  }
  const start = localMidnightToUtc(date, timeZone);
  const [year, month, day] = date.split('-').map(Number);
  const nextDate = period === 'monthly'
    ? new Date(Date.UTC(year, month, 1))
    : new Date(Date.UTC(year, month - 1, day + 1));
  const nextDateString = nextDate.toISOString().slice(0, 10);
  const end = localMidnightToUtc(nextDateString, timeZone);
  const [summary, topProducts] = await sales.getReport({ start, end, topLimit: 10, branchIds });
  return {
    period,
    timeZone,
    start: start.toISOString(),
    end: end.toISOString(),
    revenue: summary.revenue,
    transactionCount: Number(summary.transactionCount),
    topProducts
  };
}
