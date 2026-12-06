import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { sequelize } from './config/database.js';
import { redisRateLimit } from './middleware/rate-limit.js';
import { errorHandler } from './middleware/error-handler.js';
import { AppError } from './utils/errors.js';
import authRoutes from './routes/auth-routes.js';
import userRoutes from './routes/user-routes.js';
import productRoutes from './routes/product-routes.js';
import saleRoutes from './routes/sale-routes.js';
import reportRoutes from './routes/report-routes.js';
import chatRoutes from './routes/chat-routes.js';
import userRoleRoutes from './routes/user-role-routes.js';
import notificationRoutes from './routes/notification-routes.js';
import webhookRoutes from './routes/webhook-routes.js';
import auditLogRoutes from './routes/audit-log-routes.js';
import erpRoutes from './routes/erp-routes.js';
import salesmanRoutes from './routes/salesman-routes.js';
import customerRoutes from './routes/customer-routes.js';
import vendorRoutes from './routes/vendor-routes.js';
import rawMaterialRoutes from './routes/raw-material-routes.js';
import equipmentRoutes from './routes/equipment-routes.js';
import accountingRoutes from './routes/accounting-routes.js';
import inventoryRoutes from './routes/inventory-routes.js';
import salesReturnRoutes from './routes/sales-return-routes.js';
import hrisRoutes from './routes/hris-routes.js';
import posExtendedRoutes from './routes/pos-extended-routes.js';
import { createAuditTrailMiddleware } from './middleware/audit-trail.js';
import { requestSchemas } from './dto/request-schemas.js';
import { successResponse } from './utils/api-response.js';

export const healthState = { kafkaProducer: false, kafkaConsumer: false };

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed'));
    },
    credentials: true
  }));
  app.use(express.json({ limit: '64kb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (request) => request.url.startsWith('/health/') } }));
  app.use(createAuditTrailMiddleware());
  app.use('/uploads', express.static(config.uploadsDir, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1h'
  }));

  app.get('/health/live', (request, response) => response.json(successResponse({ status: 'ok' })));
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
  app.use('/api/v1', redisRateLimit({ keyPrefix: 'rate:api', limit: 120, windowSeconds: 60 }));
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/audit-logs', auditLogRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/salesmen', salesmanRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1/vendors', vendorRoutes);
  app.use('/api/v1/raw-materials', rawMaterialRoutes);
  app.use('/api/v1/equipment', equipmentRoutes);
  app.use('/api/v1/accounting', accountingRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/hris', hrisRoutes);
  app.use('/api/v1/sales-returns', salesReturnRoutes);
  app.use('/api/v1/pos', posExtendedRoutes);
  app.use('/api/v1', erpRoutes);
  app.use('/api/v1/user-roles', userRoleRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/sales', saleRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/chat', chatRoutes);

  app.use((request, response, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')));
  app.use(errorHandler);
  return app;
}

export const socketMessageSchema = requestSchemas.socketMessage;
