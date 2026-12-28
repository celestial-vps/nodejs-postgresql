import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sequelize } from '../src/config/database.js';
import '../src/config/models.js';

/** Arbitrary constant identifying the migration lock (pg_advisory_lock takes a bigint). */
const MIGRATION_LOCK_KEY = 7_420_188_001;
/** A file whose first line is this comment runs outside a transaction (see applyWithoutTransaction). */
const NO_TRANSACTION_MARKER = /^\s*--\s*migrate:no-transaction\b/;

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
  '034-mfa-recovery-codes',
  '035-store-operations',
  '036-store-branches',
  '037-role-permissions',
  '038-inventory-approval-branches',
  '039-customer-accounts',
  '040-reservation-expiry',
  '041-user-notifications',
  '042-pos-payment-methods',
  '043-customer-price-rules',
  '044-customer-return-requests',
  '045-scheduled-custom-reports',
  '046-promotion-stacking',
  '047-promotion-bundles',
  '048-pos-gift-cards',
  '049-pos-gift-card-refunds',
  '050-customer-credit-terms',
  '051-receivable-follow-ups',
  '052-product-warranty-service',
  '053-product-variants',
  '054-supplier-cost-approvals',
  '055-supplier-contracts',
  '056-fulfillment-partial-shipments',
  '057-payment-disputes',
  '058-inventory-capacity-mobile-cycle',
  '059-pos-risk-controls',
  '061-branch-operating-costs',
  '062-customer-support-tickets',
  '063-customer-store-credit',
  '064-loyalty-point-expiration',
  '065-customer-order-schedules',
  '066-price-margin-policy',
  '067-loyalty-reward-catalog',
  '068-recurring-order-drafts',
  '069-sale-exchanges',
  '070-supplier-portal',
  '071-branch-budgets',
  '072-accounting-period-reopen-audit',
  '073-support-knowledge-base',
  '074-customer-privacy-controls',
  '075-supplier-finance-workflows',
  '076-customer-engagement',
  '077-platform-governance',
  '078-pos-cash-denominations',
  '079-hr-workforce-planning',
  '080-pos-operational-controls',
  '081-pos-checkout-receipt-details',
  '082-accounting-recurring-journals',
  '083-hris-employee-experience',
  '084-product-barcode-aliases',
  '085-accounting-close-checklists',
  '086-bank-statement-reconciliation',
  '087-hris-financial-controls',
  '088-accounting-multicurrency',
  '089-hris-financial-extensions',
  '090-customer-privacy-retention-actions',
  '091-hris-governance-development',
  '092-pos-physical-registers',
  '093-hris-people-operations',
  '094-pos-merchandising',
  '095-pos-staff-productivity',
  '096-pos-service-rental-layaway',
  '097-branch-scoped-reports',
  '098-scheduled-report-branches',
  '099-supplier-return-branches',
  '100-pos-cash-handoff-branches',
  '101-pos-service-ticket-branches',
  '102-accounting-journal-branches',
  '103-accounting-journal-drafts',
  '104-pos-void-two-step-approval',
  '105-inventory-two-step-approval',
  '106-user-pos-transaction-limits',
  '107-audit-log-change-reasons',
  '108-user-branch-access-history',
  '109-user-branch-permissions',
  '110-branch-daily-closures',
  '111-pos-cashier-drafts',
  '112-customer-marketing-consent',
  '113-customer-address-book',
  '114-customer-wishlist-sharing',
  '115-pos-split-tenders',
  '116-pos-split-bills',
  '117-store-temperature-logs',
  '118-store-cleanliness-logs',
  '119-store-task-reminders',
  '120-pos-shift-notes',
  '121-sale-finish-timing',
  '122-store-asset-handovers',
  '123-purchase-receipt-evidence',
  '124-pos-staff-tips',
  '125-scheduled-inventory-transfers',
  '126-store-shipping-zones',
  '127-integration-webhooks',
  '128-public-order-tracking',
  '129-marketplace-channel-operations',
  '130-webhook-retry-queue',
  '131-layaway-installment-reminders',
  '132-product-fuzzy-search',
  '133-sale-handoffs-and-notes',
  '134-sale-handoff-confirmations',
  '135-business-planning-scenarios',
  '136-business-planning-review-and-opening-progress',
  '137-business-risk-register',
  '138-marketplace-oauth-connections',
  '139-courier-shipment-webhooks',
  '140-marketplace-payout-reconciliation',
  '141-sso-and-governance',
  '142-internal-workflows',
  '143-product-list-active-name-index',
  '144-product-list-cursor-index',
  '145-product-unit-conversions',
  '146-vendor-product-prices',
  '147-units-of-measure',
  '148-seed-units-of-measure',
  '149-product-variants-table',
  '150-sales-unit-options',
  '151-production-runs',
  '152-production-traceability-qc',
  '153-crm-campaigns',
  '154-production-recipes',
  '155-production-workflows',
  '156-production-mrp-stage-qc',
  '157-support-ticket-workflow',
  '158-navigation-menu-catalog',
  '159-navigation-menu-crud-access',
  '160-purchase-requisitions-rfq',
  '161-public-career-applications',
  '162-manual-tax-submissions',
  '163-notification-routing-rules',
  '164-production-operator-capacity',
  '165-branch-attendance-geofence',
  '166-production-work-order-equipment-capacity',
  '167-legal-entities-consolidation',
  '168-supplier-invoice-ocr-review',
  '169-intercompany-eliminations',
  '170-competitor-price-observations',
  '171-supplier-delivery-appointments',
  '172-sales-quotations',
  '173-equipment-calibrations',
  '174-supplier-invoice-three-way-match',
  '175-sustainability-emissions',
  '176-operational-registers',
  '177-operational-register-module-expansion',
  '178-operational-register-module-expansion',
  '179-operational-register-module-expansion',
  '180-operational-register-module-expansion',
  '181-operational-register-module-expansion',
  '182-operational-register-candidate-expansion',
  '183-operational-register-feature-expansion',
  '184-accounting-journal-reversals',
  '185-customer-vendor-tax-identity',
  '186-pph23-withholding',
  '187-vat-input-invoices',
  '188-sales-unpaid-order-checks',
  '189-widen-money-columns',
  '190-accounting-journal-integrity',
  '191-outbox-dead-events',
  '192-encrypt-tax-identity',
  '193-immutable-audit-history',
  '194-partition-audit-logs',
  '195-inventory-movements-brin'
];

try {
  await sequelize.authenticate();
  // One dedicated connection for the whole run: the advisory lock is session-scoped, so it must not be
  // released by the pool handing queries to a different connection.
  const client = await sequelize.connectionManager.getConnection({ type: 'write' });
  try {
    // Replicas that start together wait here; the next one in finds the migrations already applied.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id varchar(100) PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      for (const migrationId of migrations) {
        const { rows } = await client.query('SELECT id FROM schema_migrations WHERE id = $1', [migrationId]);
        if (rows.length) {
          console.info(`Migration ${migrationId} already applied`);
          continue;
        }
        const migrationPath = fileURLToPath(new URL(`../src/config/migrations/${migrationId}.sql`, import.meta.url));
        const sql = await readFile(migrationPath, 'utf8');
        if (NO_TRANSACTION_MARKER.test(sql)) await applyWithoutTransaction(client, migrationId, sql);
        else await applyInTransaction(client, migrationId, sql);
        console.info(`Applied migration ${migrationId}`);
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    }
  } finally {
    sequelize.connectionManager.releaseConnection(client);
  }
} finally {
  await sequelize.close();
}

async function applyInTransaction(client, migrationId, sql) {
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migrationId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/**
 * For statements PostgreSQL refuses inside a transaction, such as `CREATE INDEX CONCURRENTLY`.
 * Each statement runs on its own, so a failure can leave earlier statements applied: write every
 * statement to be re-runnable (`IF NOT EXISTS`). A failed `CONCURRENTLY` build leaves an INVALID index;
 * drop it before retrying. Function bodies (`$$`) are not supported here because statements are split on `;`.
 */
async function applyWithoutTransaction(client, migrationId, sql) {
  if (sql.includes('$$')) throw new Error(`${migrationId}: no-transaction migrations cannot contain $$ bodies`);
  const statements = sql
    .split('\n').filter((line) => !line.trim().startsWith('--')).join('\n')
    .split(';').map((statement) => statement.trim()).filter(Boolean);
  for (const statement of statements) await client.query(statement);
  await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migrationId]);
}
