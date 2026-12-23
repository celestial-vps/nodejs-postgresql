import { AppError } from './errors.js';

// Tax periods are calendar months in WIB (UTC+7), the time zone used for Indonesian tax administration.
const TAX_TIME_ZONE_OFFSET = '+07:00';
// Input VAT may be credited in the invoice month or at most three periods later (UU PPN Pasal 9 ayat 9a).
export const MAX_CREDIT_DELAY_PERIODS = 3;
// Highest VAT rate (UU HPP: 12% from 2025). Used only as an upper bound on the VAT of an input invoice.
export const MAX_VAT_RATE = 0.12;

export const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const periodIndex = (period) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;
const periodFromIndex = (index) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

export const nextPeriod = (period) => periodFromIndex(periodIndex(period) + 1);
export const periodOf = (isoDate) => isoDate.slice(0, 7);

/** Instants [from, to) of a tax period, for timestamp columns such as sales.created_at. */
export function periodRange(period) {
  return {
    from: new Date(`${period}-01T00:00:00${TAX_TIME_ZONE_OFFSET}`),
    to: new Date(`${nextPeriod(period)}-01T00:00:00${TAX_TIME_ZONE_OFFSET}`),
    fromDate: `${period}-01`,
    toDateExclusive: `${nextPeriod(period)}-01`
  };
}

/** Faktur pajak numbers: 16 digits (pre-Coretax NSFP) or 17 digits (Coretax). Separators are stripped. */
export function normalizeTaxInvoiceNumber(value) {
  const digits = String(value ?? '').replace(/[\s.\-]/g, '');
  if (!/^\d{16,17}$/.test(digits)) {
    throw new AppError(400, 'INVALID_TAX_INVOICE_NUMBER', 'Nomor faktur pajak harus 16 atau 17 digit');
  }
  return digits;
}

export function assertCreditPeriod(taxInvoiceDate, creditPeriod) {
  const delay = periodIndex(creditPeriod) - periodIndex(periodOf(taxInvoiceDate));
  if (delay < 0) throw new AppError(400, 'CREDIT_PERIOD_BEFORE_INVOICE', 'Masa pengkreditan tidak boleh sebelum bulan faktur pajak');
  if (delay > MAX_CREDIT_DELAY_PERIODS) {
    throw new AppError(400, 'CREDIT_PERIOD_TOO_LATE', 'PPN masukan hanya dapat dikreditkan paling lambat 3 masa pajak setelah bulan faktur');
  }
}

export function assertVatWithinRate(dppCents, vatCents) {
  if (vatCents > Math.ceil(dppCents * MAX_VAT_RATE)) {
    throw new AppError(400, 'VAT_EXCEEDS_RATE', 'PPN melebihi 12% dari DPP; periksa kembali angka pada faktur');
  }
}
