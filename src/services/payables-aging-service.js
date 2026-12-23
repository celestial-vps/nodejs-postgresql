import { PayablesAgingRepository } from '../repositories/payables-aging-repository.js';
import { fromCents, toCents } from '../utils/money.js';
/** Same buckets as the receivables aging: not yet due, then by days past due. */
export const AGING_BUCKETS = ['current', '1-30', '31-60', '61-90', '90+'];
/** Upcoming payments shown separately so finance can plan cash. */
const DUE_SOON_DAYS = 7;
const DAY_MS = 86400000;
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
export function agingBucket(daysPastDue) {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return '1-30';
  if (daysPastDue <= 60) return '31-60';
  if (daysPastDue <= 90) return '61-90';
  return '90+';
}
const emptyBuckets = () => Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket, 0]));
const formatBuckets = (cents) => Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket, fromCents(cents[bucket])]));
export function createPayablesAgingService(repository = new PayablesAgingRepository()) {
  return {
    /**
     * What is owed to suppliers on `asOf`: invoices issued by then, less payments dated by then.
     * Items without a due date count as not yet due.
     */
    async report({ asOf = todayIso(), vendorId = null } = {}) {
      const rows = await repository.listOwedAsOf({ asOf, vendorId });
      const items = [];
      for (const row of rows) {
        const totalCents = toCents(row.total);
        const paidCents = (row.payments ?? []).reduce((sum, payment) => sum + toCents(payment.amount), 0);
        const outstandingCents = totalCents - paidCents;
        if (outstandingCents <= 0) continue;
        const daysPastDue = row.dueDate ? Math.max(0, daysBetween(row.dueDate, asOf)) : 0;
        items.push({
          id: row.id,
          vendorId: row.vendorId,
          vendorName: row.vendor?.name ?? null,
          reference: row.reference,
          description: row.description,
          issueDate: row.issueDate,
          dueDate: row.dueDate,
          total: fromCents(totalCents),
          paidAmount: fromCents(paidCents),
          outstandingAmount: fromCents(outstandingCents),
          outstandingCents,
          daysPastDue,
          daysUntilDue: row.dueDate ? daysBetween(asOf, row.dueDate) : null,
          bucket: agingBucket(daysPastDue)
        });
      }
      items.sort((a, b) => b.daysPastDue - a.daysPastDue || String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999')));

      const bucketTotals = Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket, { count: 0, cents: 0 }]));
      const vendors = new Map();
      let dueSoonCount = 0;
      let dueSoonCents = 0;
      for (const item of items) {
        bucketTotals[item.bucket].count += 1;
        bucketTotals[item.bucket].cents += item.outstandingCents;
        if (item.daysUntilDue !== null && item.daysUntilDue >= 0 && item.daysUntilDue <= DUE_SOON_DAYS && item.bucket === 'current') {
          dueSoonCount += 1;
          dueSoonCents += item.outstandingCents;
        }
        const vendor = vendors.get(item.vendorId) ?? { vendorId: item.vendorId, vendorName: item.vendorName, count: 0, cents: 0, buckets: emptyBuckets(), oldestDaysPastDue: 0 };
        vendor.count += 1;
        vendor.cents += item.outstandingCents;
        vendor.buckets[item.bucket] += item.outstandingCents;
        vendor.oldestDaysPastDue = Math.max(vendor.oldestDaysPastDue, item.daysPastDue);
        vendors.set(item.vendorId, vendor);
      }
      return {
        asOf,
        totalOutstanding: fromCents(items.reduce((sum, item) => sum + item.outstandingCents, 0)),
        buckets: AGING_BUCKETS.map((bucket) => ({ bucket, count: bucketTotals[bucket].count, outstandingAmount: fromCents(bucketTotals[bucket].cents) })),
        dueSoon: { days: DUE_SOON_DAYS, count: dueSoonCount, outstandingAmount: fromCents(dueSoonCents) },
        vendors: [...vendors.values()]
          .sort((a, b) => b.cents - a.cents || String(a.vendorName).localeCompare(String(b.vendorName)))
          .map((v) => ({ vendorId: v.vendorId, vendorName: v.vendorName, count: v.count, totalOutstanding: fromCents(v.cents), buckets: formatBuckets(v.buckets), oldestDaysPastDue: v.oldestDaysPastDue })),
        items: items.map(({ outstandingCents: _cents, ...item }) => item)
      };
    }
  };
}
export const payablesAgingService = createPayablesAgingService();
