import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { sequelize } from '../src/config/database.js';
import { Vendor } from '../src/config/models.js';
import { VendorRepository } from '../src/repositories/vendor-repository.js';
import { CustomerRepository } from '../src/repositories/customer-repository.js';
import { blindIndex } from '../src/utils/field-crypto.js';

const vendors = new VendorRepository();
const customers = new CustomerRepository();
const NPWP = '0918273645546372';
const NIK = '3175010203040506';
const created = { vendors: [], customers: [] };
const rawRow = async (table, id) => (await sequelize.query(
  `SELECT npwp, nik, nitku, npwp_hash, nik_hash FROM ${table} WHERE id = :id`, { replacements: { id }, type: 'SELECT' }))[0];

after(async () => {
  if (created.vendors.length) await sequelize.query('DELETE FROM vendors WHERE id IN (:ids)', { replacements: { ids: created.vendors } });
  if (created.customers.length) await sequelize.query('DELETE FROM customers WHERE id IN (:ids)', { replacements: { ids: created.customers } });
  await sequelize.close();
});

test('vendor tax numbers are stored encrypted with blind indexes and read back as plain digits', async () => {
  const vendor = await vendors.create({ name: 'IT Vendor Enkripsi', npwp: NPWP, nik: NIK, nitku: `${NPWP}000001`, isPkp: true });
  created.vendors.push(vendor.id);
  const row = await rawRow('vendors', vendor.id);
  for (const field of ['npwp', 'nik', 'nitku']) {
    assert.match(row[field], /^enc:v1\./, `${field} is encrypted at rest`);
    assert.ok(!row[field].includes(NPWP) && !row[field].includes(NIK));
  }
  assert.equal(row.npwp_hash, blindIndex(NPWP));
  assert.equal(row.nik_hash, blindIndex(NIK));
  const loaded = await vendors.findById(vendor.id);
  assert.equal(loaded.npwp, NPWP);
  assert.equal(loaded.nik, NIK);
  assert.equal(loaded.get({ plain: true }).nitku, `${NPWP}000001`);
});

test('a full NPWP finds the vendor; a partial NPWP no longer does', async () => {
  const page = (search) => vendors.findPage({ search, page: 1, limit: 20, sortBy: 'name', sortOrder: 'asc' });
  const exact = await page(NPWP);
  assert.ok(exact.data.some((row) => row.npwp === NPWP));
  const formatted = await page('09.182.736.4-554.6372');
  assert.ok(formatted.data.some((row) => row.npwp === NPWP), 'dotted NPWP format is matched too');
  const partial = await page(NPWP.slice(0, 8));
  assert.ok(!partial.data.some((row) => row.npwp === NPWP));
  const byName = await page('IT Vendor Enkripsi');
  assert.ok(byName.data.length >= 1);
});

test('updating other fields keeps the encrypted tax numbers; clearing a number clears its hash', async () => {
  const [vendorId] = created.vendors;
  await vendors.update(vendorId, { phone: '0812000111' });
  const kept = await rawRow('vendors', vendorId);
  assert.match(kept.npwp, /^enc:v1\./);
  assert.equal(kept.npwp_hash, blindIndex(NPWP));
  await vendors.update(vendorId, { nik: null });
  const cleared = await rawRow('vendors', vendorId);
  assert.equal(cleared.nik, null);
  assert.equal(cleared.nik_hash, null);
  assert.match(cleared.npwp, /^enc:v1\./);
});

test('customer tax identity is encrypted on create and update', async () => {
  const customer = await customers.create({ name: 'IT Pelanggan Enkripsi', phone: '0812999000', nik: NIK });
  created.customers.push(customer.id);
  await customers.update(customer.id, { npwp: NPWP });
  const row = await rawRow('customers', customer.id);
  assert.match(row.nik, /^enc:v1\./);
  assert.match(row.npwp, /^enc:v1\./);
  const loaded = await customers.findById(customer.id);
  assert.equal(loaded.nik, NIK);
  assert.equal(loaded.npwp, NPWP);
});

test('the database rejects tax numbers that are neither digits nor ciphertext', async () => {
  await assert.rejects(Vendor.update({ npwp: 'not-a-number' }, { where: { id: created.vendors[0] } }), /vendors_npwp_stored/);
});
