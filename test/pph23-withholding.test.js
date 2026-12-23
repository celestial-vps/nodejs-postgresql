import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AccountingAccount, AccountingJournal, AccountingJournalLine, AccountingOpenItem, AccountingOpenItemPayment, AccountingPeriod, Vendor,
} from '../src/config/models.js';
import { createAccountingService } from '../src/services/accounting-service.js';
import { computePph23 } from '../src/utils/pph23.js';

test('PPh 23 rates follow the object category and double without a tax id', () => {
  assert.deepEqual(computePph23({ category: 'services', baseCents: 1_000_000_00, hasTaxId: true }), { rate: 2, amountCents: 20_000_00, withoutTaxId: false });
  assert.deepEqual(computePph23({ category: 'services', baseCents: 1_000_000_00, hasTaxId: false }), { rate: 4, amountCents: 40_000_00, withoutTaxId: true });
  assert.equal(computePph23({ category: 'royalty', baseCents: 500_000_00, hasTaxId: true }).amountCents, 75_000_00);
  // Withheld tax is rounded down to whole rupiah: 2% of Rp 1.234.567 = Rp 24.691,34 -> Rp 24.691.
  assert.equal(computePph23({ category: 'rent', baseCents: 1_234_567_00, hasTaxId: true }).amountCents, 24_691_00);
  assert.throws(() => computePph23({ category: 'salary', baseCents: 100, hasTaxId: true }), { code: 'INVALID_PPH23_CATEGORY' });
});

const accounts = { '2000': 'acc-payables', '1100': 'acc-receivables', '1000': 'acc-cash', '1010': 'acc-bank', '2130': 'acc-pph23' };

function setup(context, { vendor = { id: 'v1', name: 'CV Jasa', npwp: '0123456789012345', nik: null, nitku: '0123456789012345000000', taxName: 'CV JASA MANDIRI' } } = {}) {
  const state = { lines: null, payment: null, item: null, withholdings: [] };
  const item = {
    id: 'oi1', kind: 'payable', vendorId: 'v1', reference: 'INV-7', total: '1110000.00', settledAmount: '0.00', status: 'open',
    async update(values) { Object.assign(item, values); state.item = values; },
  };
  const db = {
    transaction: async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }),
  };
  const settings = { findByPk: async () => ({ mappings: {}, functionalCurrency: 'IDR' }) };
  context.mock.method(AccountingOpenItem, 'findByPk', async () => item);
  context.mock.method(Vendor, 'findByPk', async () => vendor);
  context.mock.method(AccountingAccount, 'findOne', async ({ where }) => (accounts[where.code] ? { id: accounts[where.code], code: where.code } : null));
  context.mock.method(AccountingAccount, 'findAll', async ({ where }) => {
    const ids = where.id[Object.getOwnPropertySymbols(where.id)[0]];
    return Object.values(accounts).filter((id) => ids.includes(id)).map((id) => ({ id }));
  });
  context.mock.method(AccountingPeriod, 'findOne', async () => null);
  context.mock.method(AccountingJournal, 'create', async () => ({ id: 'journal-1' }));
  context.mock.method(AccountingJournalLine, 'bulkCreate', async (lines) => { state.lines = lines; return lines; });
  context.mock.method(AccountingOpenItemPayment, 'create', async (values) => { state.payment = values; return values; });
  const taxWithholdings = { create: async (values) => { state.withholdings.push(values); return values; } };
  const service = createAccountingService({ db, cashFlowModels: { AccountingAccount, AccountingOpenItem, AccountingSetting: settings }, taxWithholdings });
  return { service, state };
}

test('a supplier payment with PPh 23 settles the gross amount, pays the net, and books the tax liability', async (context) => {
  const { service, state } = setup(context);
  // Invoice Rp 1.110.000 = DPP Rp 1.000.000 + PPN; PPh 23 is 2% of the DPP only.
  const result = await service.settleOpenItem('oi1', {
    paidAt: '2026-12-15', amount: '1110000.00', paymentMethod: 'bank_transfer',
    withholding: { category: 'services', baseAmount: '1000000.00', objectCode: '24-104-14' },
  }, 'admin-1');
  assert.deepEqual(state.lines.map(({ accountId, debit, credit }) => ({ accountId, debit, credit })), [
    { accountId: 'acc-payables', debit: '1110000.00', credit: '0.00' },
    { accountId: 'acc-bank', debit: '0.00', credit: '1090000.00' },
    { accountId: 'acc-pph23', debit: '0.00', credit: '20000.00' },
  ]);
  assert.equal(state.item.status, 'paid');
  assert.equal(result.withholding.amount, '20000.00');
  assert.equal(result.withholding.netPaid, '1090000.00');
  assert.equal(result.withholding.taxPeriod, '2026-12');
  const [record] = state.withholdings;
  assert.equal(record.taxType, 'pph23');
  assert.equal(record.vendorNpwp, '0123456789012345');
  assert.equal(record.vendorNitku, '0123456789012345000000');
  assert.equal(record.vendorTaxName, 'CV JASA MANDIRI');
  assert.equal(record.withoutTaxId, false);
  assert.equal(record.withheldAt, '2026-12-15');
  assert.equal(record.journalId, 'journal-1');
});

test('a vendor without NPWP or NIK is withheld at double the rate and flagged', async (context) => {
  const { service, state } = setup(context, { vendor: { id: 'v1', name: 'Bengkel Pak Ali', npwp: null, nik: null, nitku: null, taxName: null } });
  const result = await service.settleOpenItem('oi1', {
    paidAt: '2026-12-15', amount: '1000000.00', paymentMethod: 'cash', withholding: { category: 'services' },
  }, 'admin-1');
  assert.equal(result.withholding.rate, 4);
  assert.equal(result.withholding.amount, '40000.00');
  assert.equal(result.withholding.withoutTaxId, true);
  assert.equal(state.withholdings[0].vendorTaxName, 'Bengkel Pak Ali');
});

test('withholding is rejected for receivables and when the DPP exceeds the payment', async (context) => {
  const { service } = setup(context);
  await assert.rejects(service.settleOpenItem('oi1', {
    paidAt: '2026-12-15', amount: '500000.00', paymentMethod: 'cash', withholding: { category: 'services', baseAmount: '600000.00' },
  }, 'admin-1'), { code: 'PPH23_BASE_EXCEEDS_PAYMENT' });
  context.mock.restoreAll();
  const receivable = setup(context);
  context.mock.method(AccountingOpenItem, 'findByPk', async () => ({ id: 'oi2', kind: 'receivable', total: '100.00', settledAmount: '0.00' }));
  await assert.rejects(receivable.service.settleOpenItem('oi2', {
    paidAt: '2026-12-15', amount: '100.00', paymentMethod: 'cash', withholding: { category: 'services' },
  }, 'admin-1'), { code: 'WITHHOLDING_REQUIRES_PAYABLE' });
});

test('a payment without withholding keeps the original two-line journal', async (context) => {
  const { service, state } = setup(context);
  const result = await service.settleOpenItem('oi1', { paidAt: '2026-12-15', amount: '1110000.00', paymentMethod: 'bank_transfer' }, 'admin-1');
  assert.equal(state.lines.length, 2);
  assert.equal('withholding' in result, false);
  assert.equal(state.withholdings.length, 0);
});
