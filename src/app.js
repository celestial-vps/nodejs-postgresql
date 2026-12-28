import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { sequelize } from './config/database.js';
import { redisRateLimit, userOrIpKey } from './middleware/rate-limit.js';
import { errorHandler } from './middleware/error-handler.js';
import { AppError } from './utils/errors.js';
import authRoutes from './routes/auth-routes.js';
import navigationRoutes from './routes/navigation-routes.js';
import userRoutes from './routes/user-routes.js';
import productRoutes from './routes/product-routes.js';
import unitRoutes from './routes/unit-routes.js';
import saleRoutes from './routes/sale-routes.js';
import storeShippingRoutes from './routes/store-shipping-routes.js';
import integrationRoutes from './routes/integration-routes.js';
import externalApiRoutes from './routes/external-api-routes.js';
import publicOrderTrackingRoutes from './routes/public-order-tracking-routes.js';
import marketplaceOperationsRoutes from './routes/marketplace-operations-routes.js';
import marketplaceOAuthRoutes from './routes/marketplace-oauth-routes.js';
import reportRoutes from './routes/report-routes.js';
import chatRoutes from './routes/chat-routes.js';
import userRoleRoutes from './routes/user-role-routes.js';
import purchaseRequisitionRoutes from './routes/purchase-requisition-routes.js';
import manualTaxSubmissionRoutes from './routes/manual-tax-submission-routes.js';
import notificationRoutingRoutes from './routes/notification-routing-routes.js';
import accountingConsolidationRoutes from './routes/accounting-consolidation-routes.js';
import competitorPriceRoutes from './routes/competitor-price-routes.js';
import supplierDeliveryAppointmentRoutes from './routes/supplier-delivery-appointment-routes.js';
import salesQuotationRoutes from './routes/sales-quotation-routes.js';
import equipmentCalibrationRoutes from './routes/equipment-calibration-routes.js';
import supplierInvoiceCaptureRoutes from './routes/supplier-invoice-capture-routes.js';
import sustainabilityEmissionsRoutes from './routes/sustainability-emissions-routes.js';
import operationalRegisterRoutes from './routes/operational-register-routes.js';
import publicCareerRoutes from './routes/public-career-routes.js';
import notificationRoutes from './routes/notification-routes.js';
import notificationCenterRoutes from './routes/notification-center-routes.js';
import webhookRoutes from './routes/webhook-routes.js';
import auditLogRoutes from './routes/audit-log-routes.js';
import erpRoutes from './routes/erp-routes.js';
import salesmanRoutes from './routes/salesman-routes.js';
import customerRoutes from './routes/customer-routes.js';
import customerPrivacyRoutes from './routes/customer-privacy-routes.js';
import vendorRoutes from './routes/vendor-routes.js';
import rawMaterialRoutes from './routes/raw-material-routes.js';
import productionRoutes from './routes/production-routes.js';
import supplierCostApprovalRoutes from './routes/supplier-cost-approval-routes.js';
import supplierContractRoutes from './routes/supplier-contract-routes.js';
import equipmentRoutes from './routes/equipment-routes.js';
import accountingRoutes from './routes/accounting-routes.js';
import supplierFinanceRoutes from './routes/supplier-finance-routes.js';
import platformGovernanceRoutes from './routes/platform-governance-routes.js';
import customerEngagementRoutes from './routes/customer-engagement-routes.js';
import crmCampaignRoutes from './routes/crm-campaign-routes.js';
import inventoryRoutes from './routes/inventory-routes.js';
import salesReturnRoutes from './routes/sales-return-routes.js';
import productWarrantyRoutes from './routes/product-warranty-routes.js';
import hrisRoutes from './routes/hris-routes.js';
import hrisGovernanceRoutes from './routes/hris-governance-routes.js';
import hrWorkforcePlanningRoutes from './routes/hr-workforce-planning-routes.js';
import posExtendedRoutes from './routes/pos-extended-routes.js';
import posRegisterRoutes from './routes/pos-register-routes.js';
import posMerchandisingRoutes from './routes/pos-merchandising-routes.js';
import posServiceOrderRoutes from './routes/pos-service-order-routes.js';
import posProductivityRoutes from './routes/pos-productivity-routes.js';
import posCashierDraftRoutes from './routes/pos-cashier-draft-routes.js';
import loyaltyRewardRoutes from './routes/loyalty-reward-routes.js';
import monitoringRoutes from './routes/monitoring-routes.js';
import storeOperationsRoutes from './routes/store-operations-routes.js';
import supportKnowledgeRoutes from './routes/support-knowledge-routes.js';
import branchRoutes from './routes/branch-routes.js';
import supplierPortalRoutes from './routes/supplier-portal-routes.js';
import globalSearchRoutes from './routes/global-search-routes.js';
import businessPlanningRoutes from './routes/business-planning-routes.js';
import businessRiskRoutes from './routes/business-risk-routes.js';
import governanceAnalyticsRoutes from './routes/governance-analytics-routes.js';
import internalWorkflowRoutes from './routes/internal-workflow-routes.js';
import { createAuditTrailMiddleware } from './middleware/audit-trail.js';
import { requestSchemas } from './dto/request-schemas.js';
import { successResponse } from './utils/api-response.js';
import { correlationIdMiddleware } from './middleware/correlation-id.js';
import { httpMetricsMiddleware, registerRuntimeGauges, registry as metricsRegistry } from './config/metrics.js';
import { createHash, timingSafeEqual } from 'node:crypto';

/** Constant-time comparison of `Authorization: Bearer <token>` against the configured token. */
function bearerMatches(header, expected) {
  const supplied = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
  const digest = (value) => createHash('sha256').update(value).digest();
  return supplied !== '' && timingSafeEqual(digest(supplied), digest(expected));
}

export const healthState = { kafkaProducer: false, kafkaConsumer: false };

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('etag');
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed'));
    },
    credentials: true,
    // Lets the browser read the id to show it in error reports.
    exposedHeaders: ['X-Correlation-ID']
  }));
  app.use(correlationIdMiddleware());
  app.use(httpMetricsMiddleware());
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '64kb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.use(pinoHttp({
    logger,
    genReqId: (request) => request.correlationId,
    autoLogging: { ignore: (request) => request.url.startsWith('/health/') || request.url === '/metrics' }
  }));
  app.use(createAuditTrailMiddleware());
  app.use('/uploads', express.static(config.uploadsDir, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1h'
  }));

  app.get('/health/live', (request, response) => response.json(successResponse({ status: 'ok' })));
  // Prometheus scrape endpoint: off unless METRICS_TOKEN is set, then only with `Authorization: Bearer <token>`.
  registerRuntimeGauges({
    pool: () => sequelize.connectionManager.pool ?? null,
    outbox: async () => {
      const [row] = await sequelize.query(`SELECT
          count(*) FILTER (WHERE published_at IS NULL AND dead_at IS NULL)::int AS pending,
          count(*) FILTER (WHERE dead_at IS NOT NULL)::int AS dead
        FROM outbox_events`, { type: 'SELECT' });
      return row;
    }
  });
  app.get('/metrics', async (request, response, next) => {
    if (!config.METRICS_TOKEN) return next(new AppError(404, 'NOT_FOUND', 'Route not found'));
    if (!bearerMatches(request.headers.authorization, config.METRICS_TOKEN)) {
      return next(new AppError(401, 'METRICS_UNAUTHORIZED', 'Metrics token required'));
    }
    response.set('Content-Type', metricsRegistry.contentType);
    response.send(await metricsRegistry.metrics());
  });
  app.get('/health/ready', async (request, response) => {
    const checks = await Promise.allSettled([sequelize.authenticate(), redis.ping()]);
    const services = {
      database: checks[0].status === 'fulfilled',
      redis: checks[1].status === 'fulfilled',
      kafka: healthState.kafkaProducer && healthState.kafkaConsumer
    };
    const ready = Object.values(services).every(Boolean);
    response.status(ready ? 200 : 503).json({
      message: ready ? 'Success' : 'Service not ready',
      data: { status: ready ? 'ok' : 'not_ready', services }
    });
  });

  app.use('/webhooks', webhookRoutes);
  app.use('/api/v1', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  // 120 requests per minute per signed-in user (per IP for anonymous requests); see userOrIpKey.
  app.use('/api/v1', redisRateLimit({ keyPrefix: 'rate:api', limit: 120, windowSeconds: 60, key: userOrIpKey }));
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/navigation', navigationRoutes);
  app.use('/api/v1/audit-logs', auditLogRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/salesmen', salesmanRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1/customer-engagement', customerEngagementRoutes);
  app.use('/api/v1/crm/campaigns', crmCampaignRoutes);
  app.use('/api/v1/privacy', customerPrivacyRoutes);
  app.use('/api/v1/vendors', vendorRoutes);
  app.use('/api/v1/raw-materials', rawMaterialRoutes);
  app.use('/api/v1/production', productionRoutes);
  app.use('/api/v1/supplier-cost-approvals', supplierCostApprovalRoutes);
  app.use('/api/v1/supplier-contracts', supplierContractRoutes);
  app.use('/api/v1/supplier-portal', supplierPortalRoutes);
  app.use('/api/v1/equipment', equipmentRoutes);
  app.use('/api/v1/accounting', accountingRoutes);
  app.use('/api/v1/search', globalSearchRoutes);
  app.use('/api/v1/business-planning', businessPlanningRoutes);
  app.use('/api/v1/business-risk', businessRiskRoutes);
  app.use('/api/v1/governance', governanceAnalyticsRoutes);
  app.use('/api/v1/internal', internalWorkflowRoutes);
  app.use('/api/v1/supplier-finance', supplierFinanceRoutes);
  app.use('/api/v1/platform', platformGovernanceRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/hris', hrisRoutes);
  app.use('/api/v1/hris-governance', hrisGovernanceRoutes);
  app.use('/api/v1/hris-workforce', hrWorkforcePlanningRoutes);
  app.use('/api/v1/sales-returns', salesReturnRoutes);
  app.use('/api/v1/warranty-claims', productWarrantyRoutes);
  app.use('/api/v1/pos', posExtendedRoutes);
  app.use('/api/v1/pos/registers', posRegisterRoutes);
  app.use('/api/v1/pos-merchandising', posMerchandisingRoutes);
  app.use('/api/v1/pos/service-orders', posServiceOrderRoutes);
  app.use('/api/v1/pos-productivity', posProductivityRoutes);
  app.use('/api/v1/pos/cashier-drafts', posCashierDraftRoutes);
  app.use('/api/v1/loyalty', loyaltyRewardRoutes);
  app.use('/api/v1/monitoring', monitoringRoutes);
  app.use('/api/v1/store-operations', storeOperationsRoutes);
  app.use('/api/v1/support/knowledge', supportKnowledgeRoutes);
  app.use('/api/v1/branches', branchRoutes);
  app.use('/api/v1', erpRoutes);
  app.use('/api/v1/user-roles', userRoleRoutes);
  app.use('/api/v1/purchase-requisitions', purchaseRequisitionRoutes);
  app.use('/api/v1/accounting/tax-submissions', manualTaxSubmissionRoutes);
  app.use('/api/v1/accounting/consolidation', accountingConsolidationRoutes);
  app.use('/api/v1/competitor-prices', competitorPriceRoutes);
  app.use('/api/v1/supplier-delivery-appointments', supplierDeliveryAppointmentRoutes);
  app.use('/api/v1/sales-quotations', salesQuotationRoutes);
  app.use('/api/v1/equipment-calibrations', equipmentCalibrationRoutes);
  app.use('/api/v1/accounting/supplier-invoice-captures', supplierInvoiceCaptureRoutes);
  app.use('/api/v1/sustainability/emissions', sustainabilityEmissionsRoutes);
  app.use('/api/v1/operational-registers', operationalRegisterRoutes);
  app.use('/api/v1/notification-routing-rules', notificationRoutingRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/notification-center', notificationCenterRoutes);
  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/units', unitRoutes);
  app.use('/api/v1/sales', saleRoutes);
  app.use('/api/v1/store-shipping', storeShippingRoutes);
  app.use('/api/v1/integrations', integrationRoutes);
  app.use('/api/v1/external', externalApiRoutes);
  app.use('/api/v1/public/order-tracking', publicOrderTrackingRoutes);
  app.use('/api/v1/public/careers', publicCareerRoutes);
  app.use('/api/v1/marketplace', marketplaceOAuthRoutes);
  app.use('/api/v1/marketplace', marketplaceOperationsRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/chat', chatRoutes);

  app.use((request, response, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')));
  app.use(errorHandler);
  return app;
}

export const socketMessageSchema = requestSchemas.socketMessage;
