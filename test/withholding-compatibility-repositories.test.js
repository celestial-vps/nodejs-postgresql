import test from 'node:test';
import assert from 'node:assert/strict';
import { Op } from 'sequelize';
import { AccountingTaxWithholding, ProductCompatibility } from '../src/config/models.js';
import { ProductCompatibilityRepository } from '../src/repositories/product-compatibility-repository.js';
import { TaxWithholdingRepository } from '../src/repositories/tax-withholding-repository.js';

test('tax withholdings are listed per period with vendor and invoice details', async (context) => {
  let options;
  context.mock.method(AccountingTaxWithholding, 'findAll', async (query) => {
    options = query;
    return [{ get: () => ({
      id: 'w1', taxType: 'pph23', category: 'services', objectCode: null, baseAmount: '1000000.00', rate: '2.00', amount: '20000.00',
      vendorId: 'v1', vendor: { name: 'CV Jasa' }, vendorNpwp: '0123456789012345', vendorNitku: null, vendorTaxName: 'CV JASA',
      withoutTaxId: false, taxPeriod: '2026-12', withheldAt: '2026-12-15', certificateNumber: null, journalId: 'j1', openItem: { reference: 'INV-7' },
    }) }];
  });
  const rows = await new TaxWithholdingRepository().listByPeriod({ taxType: 'pph23', period: '2026-12', vendorId: 'v1' });
  assert.deepEqual(options.where, { taxType: 'pph23', taxPeriod: '2026-12', vendorId: 'v1' });
  assert.equal(rows[0].vendorName, 'CV Jasa');
  assert.equal(rows[0].invoiceReference, 'INV-7');
  assert.equal(rows[0].amount, '20000.00');
});

test('setting a certificate number on an unknown withholding returns null', async (context) => {
  context.mock.method(AccountingTaxWithholding, 'update', async () => [0]);
  assert.equal(await new TaxWithholdingRepository().setCertificateNumber('missing', 'BP-1'), null);
});

test('compatibility pairs are returned with the product on the other side', async (context) => {
  let where;
  const charger = { id: 'p1', name: 'Charger', sku: 'C', active: true, stock: 1 };
  const cable = { id: 'p2', name: 'Kabel', sku: 'K', active: true, stock: 4 };
  const casing = { id: 'p3', name: 'Casing', sku: 'S', active: false, stock: 0 };
  context.mock.method(ProductCompatibility, 'findAll', async (query) => {
    where = query.where;
    return [
      { id: 'a', productId: 'p1', compatibleProductId: 'p2', note: null, product: charger, compatibleProduct: cable },
      { id: 'b', productId: 'p3', compatibleProductId: 'p1', note: 'cocok', product: casing, compatibleProduct: charger },
    ];
  });
  const rows = await new ProductCompatibilityRepository().listForProduct('p1');
  assert.deepEqual(where[Op.or], [{ productId: 'p1' }, { compatibleProductId: 'p1' }]);
  assert.deepEqual(rows.map((row) => [row.id, row.productId, row.name]), [['b', 'p3', 'Casing'], ['a', 'p2', 'Kabel']]);
});
