import 'dotenv/config';
import Joi from 'joi';
import { resolve } from 'node:path';
import { validate as validateCronExpression } from 'node-cron';

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'staging', 'production').default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(3000),
  LOG_LEVEL: Joi.string().valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent').default('info'),
  ERROR_LOG_PATH: Joi.string().trim().min(1).default('logs/error.log'),
  DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).optional(),
  DB_HOST: Joi.alternatives().try(
    Joi.string().hostname(),
    Joi.string().ip({ version: ['ipv4', 'ipv6'] })
  ).optional(),
  DB_PORT: Joi.number().integer().min(1).max(65535).optional(),
  // Read replicas for heavy reports, comma separated "host[:port]". Unset: everything uses the primary.
  DB_READ_HOSTS: Joi.string().pattern(/^\s*[\w.-]+(:\d{1,5})?(\s*,\s*[\w.-]+(:\d{1,5})?)*\s*$/).optional(),
  DB_USERNAME: Joi.string().optional(),
  DB_PASSWORD: Joi.string().allow('').optional(),
  DATABASE: Joi.string().optional(),
  DB_DIALECT: Joi.string().valid('postgres').optional(),
  DB_POOL_MAX: Joi.number().integer().min(1).max(100).default(10),
  DB_POOL_MIN: Joi.number().integer().min(0).max(20).default(0),
  DB_POOL_ACQUIRE_MS: Joi.number().integer().min(1000).max(120000).default(30000),
  DB_POOL_IDLE_MS: Joi.number().integer().min(1000).max(120000).default(10000),
  DB_STATEMENT_TIMEOUT_MS: Joi.number().integer().min(0).max(300000).default(30000),
  REDIS_URL: Joi.string().uri({ scheme: ['redis', 'rediss'] }).optional(),
  REDIS_HOST: Joi.alternatives().try(
    Joi.string().hostname(),
    Joi.string().ip({ version: ['ipv4', 'ipv6'] })
  ).optional(),
  REDIS_PORT: Joi.number().integer().min(1).max(65535).optional(),
  REDIS_PASSWORD: Joi.string().allow('').optional(),
  KAFKA_BROKERS: Joi.string().min(1).custom((value, helpers) => {
    const valid = value.split(',').every((broker) => {
      const match = /^(?:\[[\da-fA-F:]+\]|[^:,]+):(\d{1,5})$/.exec(broker.trim());
      return match && Number(match[1]) >= 1 && Number(match[1]) <= 65535;
    });
    return valid ? value : helpers.error('string.kafkaBrokers');
  }).messages({ 'string.kafkaBrokers': '"KAFKA_BROKERS" must be a comma-separated list of host:port values' }).required(),
  KAFKA_CLIENT_ID: Joi.string().default('retail-pos'),
  KAFKA_GROUP_ID: Joi.string().default('retail-pos-payments'),
  KAFKA_ACCOUNTING_GROUP_ID: Joi.string().default('retail-pos-accounting'),
  // 1 for a single development broker; 3 in production (one broker can fail without data loss).
  KAFKA_REPLICATION_FACTOR: Joi.number().integer().min(1).max(5).default(1),
  // Partitions per main topic = maximum parallel consumers per group. Ordering is per key (sale id).
  KAFKA_TOPIC_PARTITIONS: Joi.number().integer().min(1).max(64).default(3),
  // Bearer token for GET /metrics (Prometheus). Unset: the endpoint returns 404.
  METRICS_TOKEN: Joi.string().min(24).optional(),
  // Run cron and delivery jobs in the API process. Set false on API replicas when `npm run worker` runs them.
  RUN_BACKGROUND_JOBS: Joi.boolean().truthy('1').falsy('0').default(true),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  // Column encryption of NIK/NPWP/NITKU and their lookup hashes: base64 of 32 random bytes each, kept apart.
  DATA_ENCRYPTION_KEY: Joi.string().optional(),
  DATA_BLIND_INDEX_KEY: Joi.string().optional(),
  JWT_ACCESS_TTL: Joi.string().pattern(/^\d+[smhd]$/).default('15m'),
  REFRESH_TOKEN_TTL_SECONDS: Joi.number().integer().min(60).default(2592000),
  MFA_ENCRYPTION_KEY: Joi.string().optional(),
  HR_PAYROLL_FINANCE_ENABLED: Joi.boolean().default(true),
  HR_BANK_EXPORT_COLUMNS: Joi.string().default('employee_code,employee_name,bank_name,account_holder,account_number,amount,reference').custom((value, helpers) => {
    const allowed = new Set(['employee_id','employee_code','employee_name','bank_name','account_holder','account_number','amount','reference','branch_code']);
    const columns = value.split(',').map((column) => column.trim());
    if (!columns.length || columns.some((column) => !allowed.has(column)) || new Set(columns).size !== columns.length
      || !columns.includes('account_number') || !columns.includes('amount')) return helpers.error('string.bankExportColumns');
    return columns.join(',');
  }).messages({ 'string.bankExportColumns': 'HR_BANK_EXPORT_COLUMNS must contain unique supported fields and include account_number and amount' }),
  CORS_ORIGINS: Joi.string().default('').custom((value, helpers) => {
    const valid = value.split(',').filter(Boolean).every((origin) => {
      try {
        const parsed = new URL(origin.trim());
        return ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === origin.trim();
      } catch {
        return false;
      }
    });
    return valid ? value : helpers.error('string.corsOrigins');
  }).messages({ 'string.corsOrigins': '"CORS_ORIGINS" must contain comma-separated HTTP origins' }),
  SSO_FRONTEND_CALLBACK_URL: Joi.string().uri({ scheme: ['https','http'] }).allow('').default(''),
  SSO_PROVIDERS_JSON: Joi.string().allow('').default('').custom((value, helpers) => {
    if (!value) return value;
    try {
      const parsed = JSON.parse(value);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return helpers.error('string.ssoProviders');
      for (const [key, provider] of Object.entries(parsed)) {
        if (!/^[a-z0-9_-]{2,40}$/.test(key) || !provider?.issuer || !provider?.authorizationUrl || !provider?.tokenUrl || !provider?.jwksUrl || !provider?.clientId || !provider?.clientSecret || !provider?.redirectUri) return helpers.error('string.ssoProviders');
      }
      return value;
    } catch { return helpers.error('string.ssoProviders'); }
  }).messages({ 'string.ssoProviders': 'SSO_PROVIDERS_JSON harus berisi konfigurasi OIDC provider valid' }),
  PAYMENT_PROVIDER: Joi.string().valid('mock', 'custom', 'xendit').default('mock'),
  PAYMENT_ADAPTER_MODULE: Joi.string().allow('').default(''),
  XENDIT_SECRET_KEY: Joi.string().min(1).optional(),
  XENDIT_CALLBACK_TOKEN: Joi.string().min(20).optional(),
  GOOGLE_VISION_API_KEY: Joi.string().min(10).allow('').default(''),
  MARKETPLACE_PROVIDER: Joi.string().valid('disabled', 'custom', 'official').default('disabled'),
  MARKETPLACE_ENABLED: Joi.boolean().default(false),
  MARKETPLACE_ADAPTER_MODULE: Joi.string().allow('').default(''),
  MARKETPLACE_API_BASE_URL: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
  MARKETPLACE_API_KEY: Joi.string().allow('').default(''),
  MARKETPLACE_API_SECRET: Joi.string().allow('').default(''),
  MARKETPLACE_WEBHOOK_SECRET: Joi.string().allow('').default(''),
  MARKETPLACE_TOKEN_ENCRYPTION_KEY: Joi.string().allow('').default(''),
  MARKETPLACE_APPLICATIONS_JSON: Joi.string().allow('').default('').custom((value, helpers) => {
    if (!value) return value;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? value : helpers.error('string.marketplaceApplications');
    } catch { return helpers.error('string.marketplaceApplications'); }
  }).messages({ 'string.marketplaceApplications': 'MARKETPLACE_APPLICATIONS_JSON harus berupa objek JSON valid' }),
  MARKETPLACE_TIMEOUT_MS: Joi.number().integer().min(1000).max(120000).default(15000),
  MARKETPLACE_RETRY_ATTEMPTS: Joi.number().integer().min(1).max(5).default(3),
  MARKETPLACE_API_VERSION: Joi.string().trim().max(40).allow('').default(''),
  COURIER_PROVIDER: Joi.string().valid('disabled', 'custom', 'biteship').default('disabled'),
  COURIER_ENABLED: Joi.boolean().default(false),
  COURIER_ADAPTER_MODULE: Joi.string().allow('').default(''),
  COURIER_API_BASE_URL: Joi.string().uri({ scheme: ['https'] }).allow('').default(''),
  COURIER_API_KEY: Joi.string().allow('').default(''),
  COURIER_API_SECRET: Joi.string().allow('').default(''),
  COURIER_ACCOUNT_ID: Joi.string().allow('').default(''),
  COURIER_WEBHOOK_SECRET: Joi.string().allow('').default(''),
  COURIER_ORIGIN_POSTAL_CODE: Joi.string().trim().pattern(/^\d{5,10}$/).allow('').default(''),
  COURIER_ORIGIN_CONTACT_NAME: Joi.string().trim().max(120).allow('').default(''),
  COURIER_ORIGIN_CONTACT_PHONE: Joi.string().trim().max(32).allow('').default(''),
  COURIER_ORIGIN_ADDRESS: Joi.string().trim().max(600).allow('').default(''),
  COURIER_COMPANIES: Joi.string().trim().allow('').default('jne,jnt,sicepat,anteraja'),
  COURIER_TIMEOUT_MS: Joi.number().integer().min(1000).max(120000).default(15000),
  COURIER_RETRY_ATTEMPTS: Joi.number().integer().min(1).max(5).default(3),
  COURIER_API_VERSION: Joi.string().trim().max(40).allow('').default(''),
  OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(100).default(1000),
  // Publish attempts before an outbox event is marked dead (backoff 2^n s, capped at 1 h: 20 ≈ 10 h of retries).
  OUTBOX_MAX_ATTEMPTS: Joi.number().integer().min(1).max(1000).default(20),
  OUTBOX_RETENTION_DAYS: Joi.number().integer().min(1).max(365).default(7),
  // Kafka consumer: attempts per message before it is sent to the dead letter topic, and the first backoff.
  KAFKA_CONSUMER_MAX_ATTEMPTS: Joi.number().integer().min(1).max(10).default(3),
  KAFKA_CONSUMER_RETRY_BASE_MS: Joi.number().integer().min(0).max(30000).default(500),
  DAILY_REPORT_CRON: Joi.string().default('0 21 * * *').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"DAILY_REPORT_CRON" must be a valid cron expression' }),
  DAILY_REPORT_TIMEZONE: Joi.string().default('Asia/Jakarta').custom((value, helpers) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return value;
    } catch {
      return helpers.error('string.timezone');
    }
  }).messages({ 'string.timezone': '"DAILY_REPORT_TIMEZONE" must be a valid IANA timezone' }),
  DAILY_REPORT_RECIPIENT: Joi.string().email().optional(),
  ACCOUNTING_DEPRECIATION_ENABLED: Joi.boolean().default(false),
  ACCOUNTING_DEPRECIATION_CRON: Joi.string().default('0 5 1 * *').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"ACCOUNTING_DEPRECIATION_CRON" must be a valid cron expression' }),
  ACCOUNTING_DEPRECIATION_TIMEZONE: Joi.string().default('Asia/Jakarta').custom((value, helpers) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return value;
    } catch {
      return helpers.error('string.timezone');
    }
  }).messages({ 'string.timezone': '"ACCOUNTING_DEPRECIATION_TIMEZONE" must be a valid IANA timezone' }),
  ACCOUNTING_RECURRING_JOURNALS_ENABLED: Joi.boolean().default(false),
  ACCOUNTING_RECURRING_JOURNALS_CRON: Joi.string().default('0 5 * * *').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"ACCOUNTING_RECURRING_JOURNALS_CRON" must be a valid cron expression' }),
  ACCOUNTING_RECURRING_JOURNALS_TIMEZONE: Joi.string().default('Asia/Jakarta').custom((value, helpers) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return value;
    } catch {
      return helpers.error('string.timezone');
    }
  }).messages({ 'string.timezone': '"ACCOUNTING_RECURRING_JOURNALS_TIMEZONE" must be a valid IANA timezone' }),
  INVENTORY_RESERVATION_MAINTENANCE_ENABLED: Joi.boolean().default(true),
  INVENTORY_RESERVATION_TTL_HOURS: Joi.number().integer().min(1).max(720).default(24),
  INVENTORY_RESERVATION_MAINTENANCE_CRON: Joi.string().default('*/15 * * * *').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"INVENTORY_RESERVATION_MAINTENANCE_CRON" must be a valid cron expression' }),
  INVENTORY_RESERVATION_MAINTENANCE_TIMEZONE: Joi.string().default('Asia/Jakarta').custom((value, helpers) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return value;
    } catch {
      return helpers.error('string.timezone');
    }
  }).messages({ 'string.timezone': '"INVENTORY_RESERVATION_MAINTENANCE_TIMEZONE" must be a valid IANA timezone' }),
  DATABASE_BACKUP_DIR: Joi.string().trim().min(1).default('D:\\RetailBackups'),
  DATABASE_BACKUP_RETENTION_DAYS: Joi.number().integer().min(1).max(3650).default(30),
  DATABASE_BACKUP_CRON: Joi.string().default('0 2 * * *').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"DATABASE_BACKUP_CRON" must be a valid cron expression' }),
  DATABASE_RESTORE_TEST_CRON: Joi.string().default('0 3 * * 0').custom((value, helpers) => (
    validateCronExpression(value) ? value : helpers.error('string.cron')
  )).messages({ 'string.cron': '"DATABASE_RESTORE_TEST_CRON" must be a valid cron expression' }),
  DATABASE_PG_DUMP_PATH: Joi.string().trim().min(1).default('pg_dump'),
  DATABASE_PG_RESTORE_PATH: Joi.string().trim().min(1).default('pg_restore'),
  OPERATIONS_ALERT_PROVIDER: Joi.string().valid('disabled', 'webhook', 'email', '').default('disabled'),
  OPERATIONS_ALERT_WEBHOOK_URL: Joi.string().allow('').default('').custom((value, helpers) => {
    if (!value) return value;
    try {
      const parsed = new URL(value);
      return ['http:', 'https:'].includes(parsed.protocol) ? value : helpers.error('string.uri');
    } catch {
      return helpers.error('string.uri');
    }
  }),
  OPERATIONS_ALERT_EMAIL_TO: Joi.string().email().allow('').default(''),
  OPERATIONS_ALERT_BACKLOG_THRESHOLD: Joi.number().integer().min(1).default(100),
  OPERATIONS_ALERT_POLL_INTERVAL_MS: Joi.number().integer().min(1000).default(60000),
  DATABASE_BACKUP_TIMEZONE: Joi.string().default('Asia/Jakarta').custom((value, helpers) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return value;
    } catch {
      return helpers.error('string.timezone');
    }
  }).messages({ 'string.timezone': '"DATABASE_BACKUP_TIMEZONE" must be a valid IANA timezone' }),
  MOCK_PAYMENT_FAILURE_RATE: Joi.number().min(0).max(1).default(0),
  UPLOADS_DIR: Joi.string().trim().min(1).default('uploads'),
  HR_DOCUMENTS_DIR: Joi.string().trim().min(1).default('private/hr-documents'),
  SMTP_HOST: Joi.alternatives().try(
    Joi.string().hostname(),
    Joi.string().ip({ version: ['ipv4', 'ipv6'] })
  ).optional(),
  SMTP_PORT: Joi.number().integer().min(1).max(65535).default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow('').optional(),
  SMTP_PASSWORD: Joi.string().allow('').optional(),
  SMTP_FROM: Joi.string().email().optional(),
  FIREBASE_SERVICE_ACCOUNT_JSON: Joi.string().optional().custom((value, helpers) => {
    try {
      const account = JSON.parse(value);
      if (!account.project_id || !account.client_email || !account.private_key) {
        return helpers.error('string.firebaseCredentials');
      }
      return value;
    } catch {
      return helpers.error('string.firebaseCredentials');
    }
  }).messages({ 'string.firebaseCredentials': '"FIREBASE_SERVICE_ACCOUNT_JSON" must be valid service-account JSON' }),
  WHATSAPP_PHONE_NUMBER_ID: Joi.string().alphanum().optional(),
  WHATSAPP_ACCESS_TOKEN: Joi.string().min(1).optional(),
  WHATSAPP_TEMPLATE_NAME: Joi.string().pattern(/^[a-z0-9_]+$/).optional(),
  WHATSAPP_LANGUAGE_CODE: Joi.string().pattern(/^[a-z]{2,3}([_-][A-Z]{2})?$/).default('id'),
  WHATSAPP_GRAPH_API_VERSION: Joi.string().pattern(/^v\d+\.\d+$/).optional(),
  ADMIN_NAME: Joi.string().default('Store Administrator'),
  ADMIN_EMAIL: Joi.string().email().default('admin@example.com'),
  ADMIN_PASSWORD: Joi.string().allow('').default(''),
  DEFAULT_ROLE_ID: Joi.string().guid({ version: ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'] })
    .default('6350e9fd-1eaf-4a8f-b9cd-1a0847c14e7e')
}).unknown(true);

const result = schema.validate(process.env, { abortEarly: false, convert: true });
if (result.error) {
  throw new Error(`Invalid environment configuration: ${result.error.details.map((detail) => `${detail.path.join('.')}: ${detail.message}`).join('; ')}`);
}

const environment = result.value;
const databaseFields = ['DB_HOST', 'DB_PORT', 'DB_USERNAME', 'DB_PASSWORD', 'DATABASE', 'DB_DIALECT'];
const hasDatabaseFields = databaseFields.some((field) => environment[field] !== undefined);
const configurationErrors = [];

if (environment.DB_POOL_MIN > environment.DB_POOL_MAX) {
  configurationErrors.push('DB_POOL_MIN: must be less than or equal to DB_POOL_MAX');
}

if (environment.NODE_ENV === 'production') {
  for (const name of ['DATA_ENCRYPTION_KEY', 'DATA_BLIND_INDEX_KEY']) {
    if (!environment[name] || Buffer.from(environment[name], 'base64').length !== 32) {
      configurationErrors.push(`${name}: required in production (base64 of 32 random bytes)`);
    }
  }
  if (environment.DATA_ENCRYPTION_KEY && environment.DATA_ENCRYPTION_KEY === environment.DATA_BLIND_INDEX_KEY) {
    configurationErrors.push('DATA_BLIND_INDEX_KEY: must differ from DATA_ENCRYPTION_KEY');
  }
}
if (environment.NODE_ENV === 'production' && environment.PAYMENT_PROVIDER === 'mock') {
  configurationErrors.push('PAYMENT_PROVIDER: mock payments are forbidden in production; configure a real payment gateway');
}
if (environment.PAYMENT_PROVIDER === 'custom' && !environment.PAYMENT_ADAPTER_MODULE) {
  configurationErrors.push('PAYMENT_ADAPTER_MODULE: provide the owner-selected payment adapter module path');
}
if (environment.PAYMENT_PROVIDER === 'xendit' && !environment.XENDIT_SECRET_KEY) {
  configurationErrors.push('XENDIT_SECRET_KEY: required when PAYMENT_PROVIDER=xendit');
}
if (environment.PAYMENT_PROVIDER === 'xendit' && !environment.XENDIT_CALLBACK_TOKEN) {
  configurationErrors.push('XENDIT_CALLBACK_TOKEN: required when PAYMENT_PROVIDER=xendit');
}
if (environment.MARKETPLACE_ENABLED && environment.MARKETPLACE_PROVIDER === 'disabled') {
  configurationErrors.push('MARKETPLACE_PROVIDER: select a provider when MARKETPLACE_ENABLED=true');
}
if (environment.MARKETPLACE_ENABLED && environment.MARKETPLACE_PROVIDER === 'custom' && !environment.MARKETPLACE_ADAPTER_MODULE) {
  configurationErrors.push('MARKETPLACE_ADAPTER_MODULE: required when MARKETPLACE_ENABLED=true');
}
if (environment.COURIER_ENABLED && environment.COURIER_PROVIDER === 'disabled') {
  configurationErrors.push('COURIER_PROVIDER: select a provider when COURIER_ENABLED=true');
}
if (environment.COURIER_ENABLED && environment.COURIER_PROVIDER === 'custom' && !environment.COURIER_ADAPTER_MODULE) {
  configurationErrors.push('COURIER_ADAPTER_MODULE: required when COURIER_ENABLED=true');
}
if (environment.COURIER_ENABLED && environment.COURIER_PROVIDER === 'biteship' && !environment.COURIER_API_KEY) {
  configurationErrors.push('COURIER_API_KEY: required when COURIER_PROVIDER=biteship');
}
if (hasDatabaseFields) {
  for (const field of ['DB_HOST', 'DB_USERNAME', 'DATABASE']) {
    if (!environment[field]) configurationErrors.push(`${field}: is required when configuring PostgreSQL with DB_* variables`);
  }
} else if (!environment.DATABASE_URL) {
  configurationErrors.push('DATABASE_URL: provide DATABASE_URL or PostgreSQL DB_* variables');
}
if (!environment.REDIS_URL && !environment.REDIS_HOST) {
  configurationErrors.push('REDIS_URL: provide REDIS_URL or REDIS_HOST');
}
const hasSmtpConfiguration = Boolean(environment.SMTP_HOST || environment.SMTP_FROM);
if (hasSmtpConfiguration && (!environment.SMTP_HOST || !environment.SMTP_FROM)) {
  configurationErrors.push('SMTP_HOST and SMTP_FROM: both are required to enable receipt email');
}
if (Boolean(environment.SMTP_USER) !== Boolean(environment.SMTP_PASSWORD)) {
  configurationErrors.push('SMTP_USER and SMTP_PASSWORD: configure both or neither');
}
const whatsAppFields = [
  environment.WHATSAPP_PHONE_NUMBER_ID,
  environment.WHATSAPP_ACCESS_TOKEN,
  environment.WHATSAPP_TEMPLATE_NAME,
  environment.WHATSAPP_GRAPH_API_VERSION
];
if (whatsAppFields.some(Boolean) && !whatsAppFields.every(Boolean)) {
  configurationErrors.push('WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_TEMPLATE_NAME, and WHATSAPP_GRAPH_API_VERSION: configure all to enable WhatsApp');
}
if (environment.DAILY_REPORT_RECIPIENT && !hasSmtpConfiguration) {
  configurationErrors.push('SMTP_HOST and SMTP_FROM: required when DAILY_REPORT_RECIPIENT is configured');
}
const alertProvider = environment.OPERATIONS_ALERT_PROVIDER || 'disabled';
if (alertProvider === 'webhook' && !environment.OPERATIONS_ALERT_WEBHOOK_URL) {
  configurationErrors.push('OPERATIONS_ALERT_WEBHOOK_URL: required when OPERATIONS_ALERT_PROVIDER=webhook');
}
if (alertProvider === 'email' && !environment.OPERATIONS_ALERT_EMAIL_TO) {
  configurationErrors.push('OPERATIONS_ALERT_EMAIL_TO: required when OPERATIONS_ALERT_PROVIDER=email');
}
if (alertProvider === 'email' && !hasSmtpConfiguration) {
  configurationErrors.push('SMTP_HOST and SMTP_FROM: required when OPERATIONS_ALERT_PROVIDER=email');
}
if (configurationErrors.length > 0) {
  throw new Error(`Invalid environment configuration: ${configurationErrors.join('; ')}`);
}

export const config = {
  ...environment,
  hrPayrollFinanceEnabled: environment.HR_PAYROLL_FINANCE_ENABLED,
  hrBankExportColumns: environment.HR_BANK_EXPORT_COLUMNS.split(',').map((column) => column.trim()),
  // "host[:port]" entries; empty when no replica is configured.
  readReplicaHosts: (environment.DB_READ_HOSTS ?? '').split(',').map((entry) => entry.trim()).filter(Boolean)
    .map((entry) => {
      const [host, port] = entry.split(':');
      return { host, ...(port ? { port: Number(port) } : {}) };
    }),
  databaseConfig: environment.DB_HOST
    ? {
        dialect: 'postgres',
        host: environment.DB_HOST,
        port: environment.DB_PORT ?? 5432,
        username: environment.DB_USERNAME,
        password: environment.DB_PASSWORD,
        database: environment.DATABASE
      }
    : environment.DATABASE_URL,
  redisConfig: environment.REDIS_URL
    ? {
        url: environment.REDIS_URL,
        ...(environment.REDIS_PASSWORD ? { password: environment.REDIS_PASSWORD } : {})
      }
    : {
        host: environment.REDIS_HOST,
        port: environment.REDIS_PORT ?? 6379,
        ...(environment.REDIS_PASSWORD ? { password: environment.REDIS_PASSWORD } : {})
      },
  corsOrigins: environment.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
  sso: {
    frontendCallbackUrl: environment.SSO_FRONTEND_CALLBACK_URL,
    providers: environment.SSO_PROVIDERS_JSON ? JSON.parse(environment.SSO_PROVIDERS_JSON) : {}
  },
  kafkaBrokers: environment.KAFKA_BROKERS.split(',').map((broker) => broker.trim()).filter(Boolean),
  paymentProvider: environment.PAYMENT_PROVIDER,
  paymentAdapterModule: environment.PAYMENT_ADAPTER_MODULE,
  marketplace: {
    enabled: environment.MARKETPLACE_ENABLED,
    provider: environment.MARKETPLACE_PROVIDER,
    adapterModule: environment.MARKETPLACE_ADAPTER_MODULE,
    apiBaseUrl: environment.MARKETPLACE_API_BASE_URL,
    apiKey: environment.MARKETPLACE_API_KEY,
    apiSecret: environment.MARKETPLACE_API_SECRET,
    webhookSecret: environment.MARKETPLACE_WEBHOOK_SECRET,
    timeoutMs: environment.MARKETPLACE_TIMEOUT_MS,
    retryAttempts: environment.MARKETPLACE_RETRY_ATTEMPTS,
    apiVersion: environment.MARKETPLACE_API_VERSION,
    tokenEncryptionKey: environment.MARKETPLACE_TOKEN_ENCRYPTION_KEY,
    applications: environment.MARKETPLACE_APPLICATIONS_JSON ? JSON.parse(environment.MARKETPLACE_APPLICATIONS_JSON) : {}
  },
  courier: {
    enabled: environment.COURIER_ENABLED,
    provider: environment.COURIER_PROVIDER,
    adapterModule: environment.COURIER_ADAPTER_MODULE,
    apiBaseUrl: environment.COURIER_API_BASE_URL,
    apiKey: environment.COURIER_API_KEY,
    apiSecret: environment.COURIER_API_SECRET,
    accountId: environment.COURIER_ACCOUNT_ID,
    webhookSecret: environment.COURIER_WEBHOOK_SECRET,
    originPostalCode: environment.COURIER_ORIGIN_POSTAL_CODE,
    originContactName: environment.COURIER_ORIGIN_CONTACT_NAME,
    originContactPhone: environment.COURIER_ORIGIN_CONTACT_PHONE,
    originAddress: environment.COURIER_ORIGIN_ADDRESS,
    companies: environment.COURIER_COMPANIES.split(',').map((company) => company.trim()).filter(Boolean),
    timeoutMs: environment.COURIER_TIMEOUT_MS,
    retryAttempts: environment.COURIER_RETRY_ATTEMPTS,
    apiVersion: environment.COURIER_API_VERSION
  },
  mockPaymentFailureRate: environment.MOCK_PAYMENT_FAILURE_RATE,
  uploadsDir: resolve(environment.UPLOADS_DIR),
  hrDocumentsDir: resolve(environment.HR_DOCUMENTS_DIR),
  smtp: hasSmtpConfiguration
    ? {
        host: environment.SMTP_HOST,
        port: environment.SMTP_PORT,
        secure: environment.SMTP_SECURE,
        ...(environment.SMTP_USER ? {
          auth: { user: environment.SMTP_USER, pass: environment.SMTP_PASSWORD }
        } : {})
      }
    : null,
  firebaseServiceAccount: environment.FIREBASE_SERVICE_ACCOUNT_JSON
    ? JSON.parse(environment.FIREBASE_SERVICE_ACCOUNT_JSON)
    : null,
  whatsApp: whatsAppFields.some(Boolean) && whatsAppFields.every(Boolean)
    ? {
        phoneNumberId: environment.WHATSAPP_PHONE_NUMBER_ID,
        accessToken: environment.WHATSAPP_ACCESS_TOKEN,
        templateName: environment.WHATSAPP_TEMPLATE_NAME,
        languageCode: environment.WHATSAPP_LANGUAGE_CODE,
        graphApiVersion: environment.WHATSAPP_GRAPH_API_VERSION
      }
      : null,
  xenditCallbackToken: environment.XENDIT_CALLBACK_TOKEN,
  googleVisionApiKey: environment.GOOGLE_VISION_API_KEY,
  xenditSecretKey: environment.XENDIT_SECRET_KEY,
  mfaEncryptionKey: environment.MFA_ENCRYPTION_KEY,
  dailyReport: environment.DAILY_REPORT_RECIPIENT
      ? {
          recipient: environment.DAILY_REPORT_RECIPIENT,
          cron: environment.DAILY_REPORT_CRON,
          timezone: environment.DAILY_REPORT_TIMEZONE
        }
        : null,
  accountingDepreciation: {
    enabled: environment.ACCOUNTING_DEPRECIATION_ENABLED,
    cron: environment.ACCOUNTING_DEPRECIATION_CRON,
    timezone: environment.ACCOUNTING_DEPRECIATION_TIMEZONE
  },
  accountingRecurringJournals: {
    enabled: environment.ACCOUNTING_RECURRING_JOURNALS_ENABLED,
    cron: environment.ACCOUNTING_RECURRING_JOURNALS_CRON,
    timezone: environment.ACCOUNTING_RECURRING_JOURNALS_TIMEZONE
  },
  inventoryReservationMaintenance: {
    enabled: environment.INVENTORY_RESERVATION_MAINTENANCE_ENABLED,
    ttlHours: environment.INVENTORY_RESERVATION_TTL_HOURS,
    cron: environment.INVENTORY_RESERVATION_MAINTENANCE_CRON,
    timezone: environment.INVENTORY_RESERVATION_MAINTENANCE_TIMEZONE
  },
  databaseBackup: {
    directory: resolve(environment.DATABASE_BACKUP_DIR),
    retentionDays: environment.DATABASE_BACKUP_RETENTION_DAYS,
    cron: environment.DATABASE_BACKUP_CRON,
    restoreTestCron: environment.DATABASE_RESTORE_TEST_CRON,
    pgDumpPath: environment.DATABASE_PG_DUMP_PATH,
    pgRestorePath: environment.DATABASE_PG_RESTORE_PATH,
    timezone: environment.DATABASE_BACKUP_TIMEZONE
  },
  operationsAlerting: {
    provider: alertProvider,
    webhookUrl: environment.OPERATIONS_ALERT_WEBHOOK_URL,
    emailTo: environment.OPERATIONS_ALERT_EMAIL_TO,
    backlogThreshold: environment.OPERATIONS_ALERT_BACKLOG_THRESHOLD,
    pollIntervalMs: environment.OPERATIONS_ALERT_POLL_INTERVAL_MS
  }
};
