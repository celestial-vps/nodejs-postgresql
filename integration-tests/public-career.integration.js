import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../src/config/database.js';
import { startApp } from './helpers.js';

const app = await startApp('/careers', '../src/routes/public-career-routes.js');
const isoDay = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const createOpening = async ({ title, status = 'open', openingDate = isoDay(-5), closingDate = null }) => {
  const id = randomUUID();
  await sequelize.query(`INSERT INTO hr_job_openings(id,title,department,employment_type,description,status,opening_date,closing_date,created_at,updated_at)
    VALUES (:id,:title,'Toko','permanent','Melayani pelanggan',:status,:openingDate,:closingDate,now(),now())`,
  { replacements: { id, title: `IT ${title}`, status, openingDate, closingDate } });
  return id;
};
const cleanup = async () => {
  await sequelize.query("DELETE FROM hr_candidates WHERE opening_id IN (SELECT id FROM hr_job_openings WHERE title LIKE 'IT %')");
  await sequelize.query("DELETE FROM hr_job_openings WHERE title LIKE 'IT %'");
};
let open;

beforeEach(async () => {
  await cleanup();
  open = await createOpening({ title: 'Kasir' });
  await createOpening({ title: 'Ditutup', status: 'closed' });
  await createOpening({ title: 'Belum mulai', openingDate: isoDay(3) });
  await createOpening({ title: 'Lewat', closingDate: isoDay(-1) });
});
after(async () => {
  await cleanup();
  await app.close();
  await sequelize.close();
});

test('only open, current openings are published', async () => {
  const list = await app.call('GET', '/careers/openings');
  assert.equal(list.status, 200);
  const ours = list.body.data.filter((row) => row.title.startsWith('IT '));
  assert.deepEqual(ours.map((row) => [row.id, row.title, row.employmentType]), [[open, 'IT Kasir', 'permanent']]);
});

test('an application gets a reference and a private tracking token, once per email and opening', async () => {
  const apply = (body) => app.call('POST', '/careers/applications', { body: { openingId: open, fullName: 'Budi Santoso', email: 'Budi@Example.com', privacyConsent: true, ...body } });
  const applied = await apply({});
  assert.equal(applied.status, 201);
  assert.match(applied.body.data.reference, /^APP-\d{8}-[0-9A-F]{6}$/);
  assert.match(applied.body.data.trackingToken, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(applied.body.data.appliedAt);
  assert.equal((await apply({ email: 'budi@example.com' })).status, 409);

  const tracked = await app.call('GET', `/careers/applications/${applied.body.data.trackingToken}`);
  assert.equal(tracked.status, 200);
  assert.deepEqual([tracked.body.data.reference, tracked.body.data.stage, tracked.body.data.openingTitle], [applied.body.data.reference, 'applied', 'IT Kasir']);
  const [stored] = await sequelize.query('SELECT email, source, privacy_consent_at FROM hr_candidates WHERE public_application_reference=:ref', { replacements: { ref: applied.body.data.reference }, type: 'SELECT' });
  assert.deepEqual([stored.email, stored.source], ['budi@example.com', 'career_portal']);
  assert.ok(stored.privacy_consent_at);
  assert.equal((await app.call('GET', `/careers/applications/${'x'.repeat(43)}`)).status, 404);
});

test('closed or unknown openings do not accept applications', async () => {
  const closed = await createOpening({ title: 'Tutup lagi', status: 'closed' });
  for (const openingId of [closed, randomUUID()]) {
    const response = await app.call('POST', '/careers/applications', { body: { openingId, fullName: 'Sari', email: 'sari@example.com', privacyConsent: true } });
    assert.equal(response.status, 404);
  }
});
