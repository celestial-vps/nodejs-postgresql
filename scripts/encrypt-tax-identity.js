// Encrypts NIK/NPWP/NITKU stored as plain digits (written before migration 192) and fills their blind indexes.
//   node --env-file=.env scripts/encrypt-tax-identity.js            dry run: counts rows to encrypt
//   node --env-file=.env scripts/encrypt-tax-identity.js --apply    encrypts in batches
// Safe to rerun: already-encrypted values are skipped. Back up the database first, and set DATA_ENCRYPTION_KEY and
// DATA_BLIND_INDEX_KEY before running: values encrypted with the development fallback key need that same key.
import { sequelize } from '../src/config/database.js';
import { config } from '../src/config/env.js';
import { blindIndex, encryptField } from '../src/utils/field-crypto.js';

const apply = process.argv.includes('--apply');
const BATCH = 500;
const PLAIN = `(npwp IS NOT NULL AND npwp NOT LIKE 'enc:v1.%') OR (nik IS NOT NULL AND nik NOT LIKE 'enc:v1.%')
  OR (nitku IS NOT NULL AND nitku NOT LIKE 'enc:v1.%')`;

if (apply && (!config.DATA_ENCRYPTION_KEY || !config.DATA_BLIND_INDEX_KEY)) {
  console.error('Refusing to --apply without DATA_ENCRYPTION_KEY and DATA_BLIND_INDEX_KEY set.');
  process.exit(1);
}

try {
  for (const table of ['customers', 'vendors']) {
    const [{ count }] = await sequelize.query(`SELECT count(*)::int AS count FROM ${table} WHERE ${PLAIN}`, { type: 'SELECT' });
    console.info(`${table}: ${count} row(s) with plain tax identity`);
    if (!apply) continue;
    let done = 0;
    for (;;) {
      const encrypted = await sequelize.transaction(async (transaction) => {
        const rows = await sequelize.query(`SELECT id, npwp, nik, nitku FROM ${table} WHERE ${PLAIN}
          ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`, { type: 'SELECT', transaction });
        for (const row of rows) {
          await sequelize.query(`UPDATE ${table} SET npwp = :npwp, nik = :nik, nitku = :nitku,
            npwp_hash = :npwpHash, nik_hash = :nikHash WHERE id = :id`, {
            replacements: {
              id: row.id,
              npwp: encryptField(row.npwp), nik: encryptField(row.nik), nitku: encryptField(row.nitku),
              npwpHash: blindIndex(row.npwp), nikHash: blindIndex(row.nik)
            },
            transaction
          });
        }
        return rows.length;
      });
      done += encrypted;
      if (encrypted < BATCH) break;
    }
    console.info(`${table}: encrypted ${done} row(s)`);
  }
  if (!apply) console.info('Dry run only. Re-run with --apply to encrypt.');
} finally {
  await sequelize.close();
}
