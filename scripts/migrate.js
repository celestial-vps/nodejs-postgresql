import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sequelize } from '../src/config/database.js';
import '../src/config/models.js';

const migrations = [
  '001-initial',
  '002-user-roles',
  '003-product-images-receipts',
  '004-notifications',
  '005-daily-report-runs',
  '006-audit-logs',
  '007-pos-erp',
  '008-customer-role',
  '009-salesman-role',
  '010-customers',
  '011-raw-materials',
  '012-equipment',
  '013-frontend-erp-fields',
  '014-accounting-ledger',
  '015-accounting-operations',
  '016-inventory-ledger',
  '017-sales-returns',
  '018-warehouse-reorder-settings',
  '019-inventory-approvals',
  '020-inventory-expiry-index',
  '021-inventory-operations',
  '022-inventory-planning',
  '023-warehouse-quality-transfer-costs',
  '024-hris',
  '025-hris-extended',
  '026-pos-extended',
  '027-hris-people-compensation',
  '028-pos-business-policies',
  '029-pos-price-rules',
  '030-hr-private-documents',
  '031-pos-offline-review-status',
  '032-xendit-settlement-sync',
  '033-account-security',
  '034-mfa-recovery-codes'
];

try {
  await sequelize.authenticate();
  await sequelize.query('CREATE TABLE IF NOT EXISTS schema_migrations (id varchar(100) PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const migrationId of migrations) {
    const [existing] = await sequelize.query('SELECT id FROM schema_migrations WHERE id = :id', {
      replacements: { id: migrationId }
    });
    if (existing.length === 0) {
      const migrationPath = fileURLToPath(new URL(`../src/config/migrations/${migrationId}.sql`, import.meta.url));
      const sql = await readFile(migrationPath, 'utf8');
      await sequelize.transaction(async (transaction) => {
        await sequelize.query(sql, { transaction });
        await sequelize.query('INSERT INTO schema_migrations (id) VALUES (:id)', {
          replacements: { id: migrationId },
          transaction
        });
      });
      console.info(`Applied migration ${migrationId}`);
    } else {
      console.info(`Migration ${migrationId} already applied`);
    }
  }
} finally {
  await sequelize.close();
}
