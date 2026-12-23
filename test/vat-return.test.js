import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { Sale, VatInputInvoice } from '../src/config/models.js';
import { VatRepository } from '../src/repositories/vat-repository.js';
import { createVatReturnService } from '../src/services/vat-return-service.js';
import { assertCreditPeriod, normalizeTaxInvoiceNumber, periodRange } from '../src/utils/vat.js';

const pkpVendor = { id: 'v1', name: 'PT Pemasok', taxName: 'PT PEMASOK JAYA', npwp: '0123456789012345', nik: null, isPkp: true, active: true };

test('tax periods are WIB months and the credit window is the invoice month plus three periods', () => {
  const range = periodRange('2026-12');
  assert.equal(range.from.toISOString(), '2026-11-30T17:00:00.000Z');
  assert.equal(range.to.toISOString(), '2026-12-31T17:00:00.000Z');
  assert.equal(range.toDateExclusive, '2027-01-01');
  assert.doesNotThrow(() => assertCreditPeriod('2026-10-20', '2027-01'));
  assert.throws(() => assertCreditPeriod('2026-10-20', '2027-02'), { code: 'CREDIT_PERIOD_TOO_LATE' });
  assert.throws(() => assertCreditPeriod('2026-10-20', '2026-09'), { code: 'CREDIT_PERIOD_BEFORE_INVOICE' });
  assert.equal(normalizeTaxInvoiceNumber('010.000-26.12345678'), '0100002612345678');
  assert.throws(() => normalizeTaxInvoiceNumber('12345'), { code: 'INVALID_TAX_INVOICE_NUMBER' });
});

function setup({ vendor = pkpVendor, existing = null, sums = {} } = {}) {
  const created = [];
  const vatRepository = {
    findActiveInputInvoiceByNumber: async () => existing,
    createInputInvoice: async (values) => { created.push(values); return { id: 'in-1', status: 'active', ...values }; },
    sumPosSales: async () => sums.pos ?? { count: 0, dpp: '0.00', vat: '0.00' },
    sumReceivableInvoices: async (args) => { created.push({ receivableArgs: args }); return sums.receivables ?? { count: 0, dpp: '0.00', vat: '0.00' }; },
    sumSalesReturns: async () => sums.returns ?? { count: 0, dpp: '0.00', vat: '0.00' },
    sumInputVat: async () => sums.input ?? { count: 0, dpp: '0.00', vat: '0.00' },
  };
  const service = createVatReturnService({
    vatRepository,
    vendorRepository: { findById: async () => vendor },
    accountMappings: async () => ({ taxPayable: '2100', salesRevenue: '4000' }),
  });
  return { service, created };
}

const invoice = { vendorId: 'v1', taxInvoiceNumber: '04002600000012345', taxInvoiceDate: '2026-12-03', dpp: '1000000.00', vatAmount: '110000.00' };

test('an input invoice from a PKP vendor is stored with a vendor snapshot and the invoice month as default period', async () => {
  const { service, created } = setup();
  const row = await service.createInputInvoice({ ...invoice, reference: ' PO-7 ' }, 'admin-1');
  assert.equal(row.creditPeriod, '2026-12');
  assert.deepEqual(created[0], {
    vendorId: 'v1', taxInvoiceNumber: '04002600000012345', taxInvoiceDate: '2026-12-03', dpp: '1000000.00', vatAmount: '110000.00',
    creditPeriod: '2026-12', vendorNpwp: '0123456789012345', vendorName: 'PT PEMASOK JAYA', reference: 'PO-7', createdBy: 'admin-1',
  });
});

test('input invoices are rejected from non-PKP vendors, twice, or with VAT above 12%', async () => {
  await assert.rejects(setup({ vendor: { ...pkpVendor, isPkp: false } }).service.createInputInvoice(invoice, 'a'), { code: 'VENDOR_NOT_PKP' });
  await assert.rejects(setup({ vendor: { ...pkpVendor, npwp: null } }).service.createInputInvoice(invoice, 'a'), { code: 'VENDOR_NOT_PKP' });
  await assert.rejects(setup({ existing: { id: 'old' } }).service.createInputInvoice(invoice, 'a'), { code: 'TAX_INVOICE_ALREADY_CREDITED' });
  await assert.rejects(setup().service.createInputInvoice({ ...invoice, vatAmount: '130000.00' }, 'a'), { code: 'VAT_EXCEEDS_RATE' });
  await assert.rejects(setup().service.createInputInvoice({ ...invoice, creditPeriod: '2027-04' }, 'a'), { code: 'CREDIT_PERIOD_TOO_LATE' });
});

test('the VAT return nets output VAT (sales and invoices less returns) against input VAT', async () => {
  const { service, created } = setup({ sums: {
    pos: { count: 120, dpp: '50000000.00', vat: '5500000.00' },
    receivables: { count: 3, dpp: '10000000.00', vat: '1100000.00' },
    returns: { count: 2, dpp: '1000000.00', vat: '110000.00' },
    input: { count: 4, dpp: '40000000.00', vat: '4400000.00' },
  } });
  const result = await service.getVatReturn('2026-12');
  assert.equal(result.output.totalDpp, '59000000.00');
  assert.equal(result.output.totalVat, '6490000.00');
  assert.equal(result.netVat, '2090000.00');
  assert.equal(result.result, 'underpaid');
  assert.deepEqual({ tax: created[0].receivableArgs.taxAccountCode, revenue: created[0].receivableArgs.revenueAccountCode }, { tax: '2100', revenue: '4000' });
  const overpaid = await setup({ sums: { input: { count: 1, dpp: '1000000.00', vat: '110000.00' } } }).service.getVatReturn('2026-12');
  assert.equal(overpaid.result, 'overpaid');
  assert.equal(overpaid.netVat, '110000.00');
});

test('the repository sums completed sales in the period and only active input invoices', async (context) => {
  let saleQuery; let inputQuery;
  context.mock.method(Sale, 'findOne', async (query) => { saleQuery = query; return { count: '2', subtotal: '300.00', discount: '50.00', vat: '27.50' }; });
  context.mock.method(VatInputInvoice, 'findOne', async (query) => { inputQuery = query; return { count: '0', dpp: null, vat: null }; });
  const repository = new VatRepository();
  const range = periodRange('2026-12');
  assert.deepEqual(await repository.sumPosSales(range), { count: 2, dpp: '250.00', vat: '27.50' });
  assert.equal(saleQuery.where.status, 'done');
  assert.equal(saleQuery.where.createdAt[Op.gte].toISOString(), range.from.toISOString());
  assert.deepEqual(await repository.sumInputVat('2026-12'), { count: 0, dpp: '0.00', vat: '0.00' });
  assert.deepEqual(inputQuery.where, { creditPeriod: '2026-12', status: 'active' });
});
