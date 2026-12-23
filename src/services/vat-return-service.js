import { VatRepository } from '../repositories/vat-repository.js';
import { VendorRepository } from '../repositories/vendor-repository.js';
import { AppError } from '../utils/errors.js';
import {
  assertCreditPeriod, assertVatWithinRate, MAX_CREDIT_DELAY_PERIODS, normalizeTaxInvoiceNumber, periodOf, periodRange
} from '../utils/vat.js';
import { accountingService } from './accounting-service.js';

const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (cents) => (cents / 100).toFixed(2);

const inputInvoiceDto = (row) => ({
  id: row.id,
  vendorId: row.vendorId,
  vendorName: row.vendorName,
  vendorNpwp: row.vendorNpwp,
  taxInvoiceNumber: row.taxInvoiceNumber,
  taxInvoiceDate: row.taxInvoiceDate,
  dpp: Number(row.dpp).toFixed(2),
  vatAmount: Number(row.vatAmount).toFixed(2),
  creditPeriod: row.creditPeriod,
  reference: row.reference ?? null,
  status: row.status,
  voidReason: row.voidReason ?? null
});

/**
 * Monthly VAT return (SPT Masa PPN) preparation. Business rules live here; data access goes through
 * VatRepository (Sequelize) and VendorRepository.
 */
export function createVatReturnService({
  vatRepository = new VatRepository(),
  vendorRepository = new VendorRepository(),
  accountMappings = () => accountingService.getSettings()
} = {}) {
  return {
    async createInputInvoice(input, userId) {
      const vendorRecord = await vendorRepository.findById(input.vendorId);
      const vendor = vendorRecord && (typeof vendorRecord.get === 'function' ? vendorRecord.get({ plain: true }) : vendorRecord);
      if (!vendor?.active) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Pemasok tidak ditemukan atau tidak aktif');
      const taxId = vendor.npwp || vendor.nik;
      // Only a PKP can issue a creditable tax invoice.
      if (!vendor.isPkp || !taxId) {
        throw new AppError(400, 'VENDOR_NOT_PKP', 'PPN masukan hanya dari pemasok PKP yang memiliki NPWP/NIK; lengkapi identitas pajak pemasok dahulu');
      }
      const taxInvoiceNumber = normalizeTaxInvoiceNumber(input.taxInvoiceNumber);
      const creditPeriod = input.creditPeriod || periodOf(input.taxInvoiceDate);
      assertCreditPeriod(input.taxInvoiceDate, creditPeriod);
      const dppCents = toCents(input.dpp);
      const vatCents = toCents(input.vatAmount);
      assertVatWithinRate(dppCents, vatCents);
      if (await vatRepository.findActiveInputInvoiceByNumber(taxInvoiceNumber)) {
        throw new AppError(409, 'TAX_INVOICE_ALREADY_CREDITED', 'Faktur pajak ini sudah tercatat dan tidak boleh dikreditkan dua kali');
      }
      try {
        return inputInvoiceDto(await vatRepository.createInputInvoice({
          vendorId: vendor.id,
          taxInvoiceNumber,
          taxInvoiceDate: input.taxInvoiceDate,
          dpp: fromCents(dppCents),
          vatAmount: fromCents(vatCents),
          creditPeriod,
          vendorNpwp: taxId,
          vendorName: vendor.taxName || vendor.name,
          reference: input.reference?.trim() || null,
          createdBy: userId
        }));
      } catch (error) {
        if (error?.name === 'SequelizeUniqueConstraintError') {
          throw new AppError(409, 'TAX_INVOICE_ALREADY_CREDITED', 'Faktur pajak ini sudah tercatat dan tidak boleh dikreditkan dua kali');
        }
        throw error;
      }
    },

    async listInputInvoices({ period, includeVoid = false }) {
      return (await vatRepository.listInputInvoices({ creditPeriod: period, includeVoid })).map(inputInvoiceDto);
    },

    async voidInputInvoice(id, reason, userId) {
      const voided = await vatRepository.voidInputInvoice(id, { reason: reason.trim(), voidedBy: userId });
      if (!voided) throw new AppError(404, 'TAX_INVOICE_NOT_FOUND', 'Faktur pajak masukan tidak ditemukan atau sudah dibatalkan');
      return inputInvoiceDto(voided);
    },

    /** Summary of one tax period: output VAT (PK), input VAT (PM) and the amount to pay or carry forward. */
    async getVatReturn(period) {
      const range = periodRange(period);
      const mappings = await accountMappings();
      const [posSales, receivableInvoices, salesReturns, input] = await Promise.all([
        vatRepository.sumPosSales(range),
        vatRepository.sumReceivableInvoices({
          ...range, taxAccountCode: mappings.taxPayable, revenueAccountCode: mappings.salesRevenue
        }),
        vatRepository.sumSalesReturns(range),
        vatRepository.sumInputVat(period)
      ]);
      const outputVatCents = toCents(posSales.vat) + toCents(receivableInvoices.vat) - toCents(salesReturns.vat);
      const outputDppCents = toCents(posSales.dpp) + toCents(receivableInvoices.dpp) - toCents(salesReturns.dpp);
      const netCents = outputVatCents - toCents(input.vat);
      return {
        period,
        output: {
          posSales, receivableInvoices, salesReturns,
          totalDpp: fromCents(outputDppCents),
          totalVat: fromCents(outputVatCents)
        },
        input: { ...input, maxCreditDelayPeriods: MAX_CREDIT_DELAY_PERIODS },
        netVat: fromCents(Math.abs(netCents)),
        result: netCents > 0 ? 'underpaid' : netCents < 0 ? 'overpaid' : 'nil'
      };
    }
  };
}

export const vatReturnService = createVatReturnService();
