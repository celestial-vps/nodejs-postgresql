import test from 'node:test';
import assert from 'node:assert/strict';
import { requestSchemas } from '../src/dto/request-schemas.js';
import { customerDto } from '../src/dto/customer-dto.js';
import { createVendorService } from '../src/services/vendor-service.js';
import { assertTaxIdentity, maskTaxNumber, taxIdentityError, taxIdentityValues } from '../src/utils/tax-identity.js';

const NPWP16 = '0123456789012345';
const NIK = '3171012345678901';

test('request schemas normalise formatted tax numbers to digits', () => {
  const { error, value } = requestSchemas.vendorCreate.validate({
    name: 'PT Sumber', npwp: '01.234.567.8-901.000', nitku: '', isPkp: true,
  });
  assert.equal(error, undefined);
  assert.equal(value.npwp, '012345678901000');
  assert.equal(value.nitku, '');
  assert.match(requestSchemas.vendorCreate.validate({ name: 'X', nik: '12345' }).error.message, /nik.*16 digit/);
  assert.match(requestSchemas.vendorUpdate.validate({ npwp: '12A4567890123456' }).error.message, /npwp/);
});

test('NITKU must extend the 16-digit NPWP or the NIK', () => {
  assert.equal(taxIdentityError({ npwp: NPWP16, nitku: `${NPWP16}000000` }), null);
  assert.equal(taxIdentityError({ nik: NIK, nitku: `${NIK}000001` }), null);
  assert.match(taxIdentityError({ npwp: NPWP16, nitku: `${NIK}000000` }), /diawali/);
  assert.match(taxIdentityError({ nitku: `${NPWP16}000000` }), /memerlukan/);
  // A legacy 15-digit NPWP cannot be the base of a 22-digit NITKU.
  assert.match(taxIdentityError({ npwp: '012345678901000', nitku: `${NPWP16}000000` }), /memerlukan/);
  assert.match(taxIdentityError({ nik: '0000000000000000' }), /NIK tidak valid/);
});

test('updates are checked against the stored identity, and a PKP needs a tax number', () => {
  assert.doesNotThrow(() => assertTaxIdentity({ nitku: `${NPWP16}000002` }, { npwp: NPWP16 }));
  assert.throws(() => assertTaxIdentity({ npwp: null }, { npwp: NPWP16, nitku: `${NPWP16}000002` }), { code: 'INVALID_TAX_IDENTITY' });
  assert.throws(() => assertTaxIdentity({ isPkp: true }, {}), { code: 'INVALID_TAX_IDENTITY', message: /PKP/ });
});

test('empty strings clear tax fields and untouched fields stay out of the update', () => {
  assert.deepEqual(taxIdentityValues({ npwp: '', taxName: 'PT A', name: 'ignored' }), { npwp: null, taxName: 'PT A' });
  assert.equal(maskTaxNumber(NIK), '••••••••••••8901');
  assert.equal(maskTaxNumber(null), null);
});

test('customer tax numbers are only included in the administrator view', () => {
  const row = { id: 'c1', name: 'Budi', salesmanId: 's1', active: true, nik: NIK, npwp: null, isPkp: false };
  assert.equal('taxIdentity' in customerDto(row), false);
  assert.deepEqual(customerDto(row, { includeTaxIdentity: true }).taxIdentity, {
    npwp: null, nik: NIK, nitku: null, taxName: null, taxAddress: null, isPkp: false,
  });
});

test('vendor service rejects an inconsistent identity before writing', async () => {
  let written = null;
  const service = createVendorService({ vendorRepository: {
    create: async (values) => { written = values; return values; },
    findById: async () => ({ npwp: NPWP16, nitku: null, nik: null, isPkp: false }),
    update: async (_id, values) => { written = values; return values; },
  } });
  await assert.rejects(service.create({ name: 'V', isPkp: true }), { code: 'INVALID_TAX_IDENTITY' });
  assert.equal(written, null);
  await assert.rejects(service.update('v1', { nitku: `${NIK}000000` }), { code: 'INVALID_TAX_IDENTITY' });
  const updated = await service.update('v1', { nitku: `${NPWP16}000000`, taxName: '' });
  assert.equal(updated.nitku, `${NPWP16}000000`);
  assert.equal(updated.taxName, null);
});
