import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { config } from './config/env.js';
import { kafka, PAYMENT_TOPIC } from './config/kafka.js';
import { logger } from './config/logger.js';
import { redis } from './config/redis.js';
import { sequelize } from './config/database.js';
import { createApp, healthState, socketMessageSchema } from './app.js';
import { verifyAccessToken } from './services/auth-service.js';
import { createPaymentGateway } from './services/payment-gateway.js';
import { createPaymentService } from './services/payment-service.js';
import { setPaymentStatusPublisher } from './services/payment-status-publisher.js';
import { startOutboxPublisher } from './services/outbox-service.js';
import { createConfiguredEmailWorker } from './services/email-service.js';
import { createConfiguredNotificationWorker } from './services/notification-service.js';
import { createConfiguredDailyReportCron } from './services/daily-report-cron.js';
import { createConfiguredScheduledCustomReportCron } from './services/scheduled-custom-report-cron.js';
import { createConfiguredAssetDepreciationCron } from './services/asset-depreciation-cron.js';
import { createConfiguredAccountingRecurringJournalCron } from './services/accounting-recurring-journal-cron.js';
import { createConfiguredInventoryReservationMaintenanceCron } from './services/inventory-reservation-cron.js';
import { createConfiguredReceivableReminderCron } from './services/receivable-reminder-cron.js';
import { createLoyaltyPointsExpirationJob } from './services/loyalty-points-expiration-cron.js';
import { createCustomerOrderScheduleJob } from './services/customer-order-schedule-cron.js';
import { createConfiguredStoreTaskReminderCron } from './services/store-task-reminder-cron.js';
import { createMarketplaceSyncCron } from './services/marketplace-sync-cron.js';
import { createWebhookDeliveryCron } from './services/webhook-delivery-cron.js';
import { createLayawayReminderCron } from './services/layaway-reminder-cron.js';
import { databaseBackupService } from './services/database-backup-service.js';
import { operationsMonitoringService } from './services/operations-monitoring-service.js';
import { createMessage } from './services/chat-service.js';
import { addSupportTicketMessage, getSupportTicketReadState, listSupportTicketMessages, markSupportTicketRead, processOverdueSupportTickets, setSupportTicketEventPublisher, setSupportTicketMessagePublisher } from './services/support-ticket-service.js';
import { supportTicketSchemas } from './dto/support-ticket-schemas.js';
import { requestSchemas } from './dto/request-schemas.js';

const server = createServer(createApp());
let producer;
let consumer;
let admin;
let stopOutboxPublisher = () => {};
let stopEmailWorker = async () => {};
let stopNotificationWorker = async () => {};
let stopDailyReportCron = () => {};
let stopScheduledCustomReportCron = () => {};
let stopAssetDepreciationCron = () => {};
let stopAccountingRecurringJournalCron = () => {};
let stopInventoryReservationMaintenanceCron = () => {};
let stopReceivableReminderCron = () => {};
let stopLoyaltyPointsExpirationCron = () => {};
let stopCustomerOrderScheduleCron = () => {};
let stopStoreTaskReminderCron = () => {};
let stopMarketplaceSyncCron = () => {};
let stopWebhookDeliveryCron = () => {};
let stopLayawayReminderCron = () => {};
let stopDatabaseBackup = () => {};
let stopOperationsMonitoring = () => {};
const io = new SocketServer(server, {
  cors: {
    origin: config.corsOrigins,
    credentials: true
  },
  maxHttpBufferSize: 64 * 1024
});

const supportTicketRoom = (ticketId) => `support-ticket:${ticketId}`;
setSupportTicketMessagePublisher(({ ticketId, message }) => {
  io.to(supportTicketRoom(ticketId)).emit('support-ticket:message', message);
});
setSupportTicketEventPublisher(({ ticketId, userId, event, data }) => {
  if (userId) io.to(`user:${userId}`).emit(event, data);
  else if (ticketId) io.to(supportTicketRoom(ticketId)).emit(event, data);
});

setPaymentStatusPublisher(({ saleId, status, userId }) => {
  const event = { saleId, status };
  io.to(`user:${userId}`).emit('sale:status', event);
  io.to('admins').emit('sale:status', event);
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.accessToken;
    if (typeof token !== 'string') return next(new Error('Authentication required'));
    socket.data.user = await verifyAccessToken(token);
    return next();
  } catch (error) {
    logger.warn({ err: error }, 'socket authentication failed');
    return next(new Error('Authentication failed'));
  }
});

const socketRateLimitScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

io.on('connection', (socket) => {
  const user = socket.data.user;
  socket.join(`user:${user.id}`);
  if (user.role === 'admin') socket.join('admins');

  socket.on('support-ticket:join', async (payload, acknowledge) => {
    const response = typeof acknowledge === 'function' ? acknowledge : () => {};
    const parsed = supportTicketSchemas.ticketJoin.validate(payload, { abortEarly: false, convert: true });
    if (parsed.error) {
      response({ error: 'Invalid support ticket' });
      return;
    }
    const { ticketId } = parsed.value;
    try {
      // Check ownership/admin access before exposing a private ticket room.
      await listSupportTicketMessages(user, ticketId);
      await socket.join(supportTicketRoom(ticketId));
      const messages = await listSupportTicketMessages(user, ticketId);
      const readState = await getSupportTicketReadState(user, ticketId);
      response({ data: messages, readAt: readState.readAt });
    } catch (error) {
      response({ error: error?.status === 404 ? 'Support ticket not found' : 'Unable to join support ticket' });
    }
  });

  socket.on('support-ticket:leave', (payload) => {
    const parsed = supportTicketSchemas.ticketJoin.validate(payload, { abortEarly: true, convert: true });
    if (parsed.error) return;
    socket.leave(supportTicketRoom(parsed.value.ticketId));
  });

  socket.on('support-ticket:send', async (payload, acknowledge) => {
    const response = typeof acknowledge === 'function' ? acknowledge : () => {};
    const parsed = supportTicketSchemas.socketMessage.validate(payload, { abortEarly: false, convert: true });
    if (parsed.error) {
      response({ error: 'Message must contain 1-2000 characters' });
      return;
    }
    const { ticketId, message } = parsed.value;
    if (!socket.rooms.has(supportTicketRoom(ticketId))) {
      response({ error: 'Join the support ticket before sending a message' });
      return;
    }
    try {
      const count = await redis.eval(socketRateLimitScript, 1, `rate:support:socket:${user.id}`, 60);
      if (count > 30) {
        response({ error: 'Terlalu banyak pesan. Coba lagi sebentar.' });
        return;
      }
      const entry = await addSupportTicketMessage(user, ticketId, message);
      response({ data: entry });
    } catch (error) {
      response({ error: error?.message ?? 'Unable to send support ticket message' });
    }
  });

  socket.on('support-ticket:typing', (payload) => {
    const parsed = supportTicketSchemas.ticketJoin.validate(payload, { abortEarly: true, convert: true });
    if (parsed.error || !socket.rooms.has(supportTicketRoom(parsed.value.ticketId))) return;
    socket.to(supportTicketRoom(parsed.value.ticketId)).emit('support-ticket:typing', {
      ticketId: parsed.value.ticketId, userId: user.id, userName: user.name
    });
  });

  socket.on('support-ticket:read', async (payload) => {
    const parsed = supportTicketSchemas.ticketJoin.validate(payload, { abortEarly: true, convert: true });
    if (parsed.error || !socket.rooms.has(supportTicketRoom(parsed.value.ticketId))) return;
    try { await markSupportTicketRead(user, parsed.value.ticketId); }
    catch (error) { logger.warn({ err: error, userId: user.id }, 'support ticket read receipt failed'); }
  });

  socket.on('chat:join', (payload, acknowledge) => {
    const response = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (payload?.room !== 'store') {
      response({ error: 'Only the authorized store room is available' });
      return;
    }
    socket.join('store');
    response({ joined: 'store' });
  });

  socket.on('chat:send', async (payload, acknowledge) => {
    const response = typeof acknowledge === 'function' ? acknowledge : () => {};
    const parsed = socketMessageSchema.validate(payload, { abortEarly: false, convert: true });
    if (parsed.error) {
      response({ error: 'Message must contain 1-2000 characters' });
      return;
    }
    try {
      const count = await redis.eval(socketRateLimitScript, 1, `rate:chat:socket:${user.id}`, 10);
      if (count > 10) {
        response({ error: 'Chat rate limit exceeded' });
        return;
      }
      const message = await createMessage(user, parsed.value.message);
      const result = {
        id: message.id,
        userId: message.userId,
        userName: message.userName,
        message: message.message,
        createdAt: message.createdAt
      };
      io.to('store').emit('chat:message', result);
      response({ data: result });
    } catch (error) {
      logger.error({ err: error, userId: user.id }, 'chat message failed');
      response({ error: 'Unable to send message' });
    }
  });
});

async function start() {
  await sequelize.authenticate();
  await redis.connect();
  await redis.ping();

  try {
    producer = kafka.producer();
    consumer = kafka.consumer({ groupId: config.KAFKA_GROUP_ID });
    admin = kafka.admin();
    const updateKafkaHealth = () => {
      operationsMonitoringService.setKafkaConnected(healthState.kafkaProducer && healthState.kafkaConsumer);
    };
    producer.on(producer.events.CONNECT, () => { healthState.kafkaProducer = true; updateKafkaHealth(); });
    producer.on(producer.events.DISCONNECT, () => { healthState.kafkaProducer = false; updateKafkaHealth(); });
    consumer.on(consumer.events.CONNECT, () => { healthState.kafkaConsumer = true; updateKafkaHealth(); });
    consumer.on(consumer.events.DISCONNECT, () => { healthState.kafkaConsumer = false; updateKafkaHealth(); });
    consumer.on(consumer.events.CRASH, ({ payload }) => {
      healthState.kafkaConsumer = false;
      updateKafkaHealth();
      logger.error(
        { err: payload.error, restart: payload.restart },
        'Kafka payment consumer crashed'
      );
    });
    await producer.connect();
    await consumer.connect();
    await admin.connect();
    await admin.createTopics({
      waitForLeaders: true,
      topics: [{ topic: PAYMENT_TOPIC, numPartitions: 3, replicationFactor: 1 }]
    });
    await consumer.subscribe({ topic: PAYMENT_TOPIC, fromBeginning: true });

    const paymentService = createPaymentService(await createPaymentGateway());
    await consumer.run({
      autoCommit: false,
      eachMessage: async ({ topic, partition, message }) => {
        const event = JSON.parse(message.value.toString());
        const parsed = requestSchemas.paymentEvent.validate(event, { abortEarly: false });
        if (parsed.error) throw new Error('Invalid payment event received from Kafka');
        await paymentService.process({ saleId: parsed.value.saleId });
        await consumer.commitOffsets([{
          topic,
          partition,
          offset: (BigInt(message.offset) + 1n).toString()
        }]);
      }
    });
    stopOutboxPublisher = startOutboxPublisher(producer);
  } catch (error) {
    if (config.NODE_ENV !== 'development') throw error;
    healthState.kafkaProducer = false;
    healthState.kafkaConsumer = false;
    logger.warn({ err: error }, 'Kafka unavailable; starting local API without payment processing');
    await Promise.allSettled([consumer?.disconnect(), producer?.disconnect(), admin?.disconnect()]);
    producer = undefined;
    consumer = undefined;
    admin = undefined;
  }
  const emailWorker = createConfiguredEmailWorker();
  if (emailWorker) {
    emailWorker.start();
    stopEmailWorker = () => emailWorker.stop();
  }
  const notificationWorker = createConfiguredNotificationWorker();
  if (notificationWorker) {
    notificationWorker.start();
    stopNotificationWorker = () => notificationWorker.stop();
  }
  const dailyReportTask = createConfiguredDailyReportCron();
  if (dailyReportTask) stopDailyReportCron = () => dailyReportTask.stop();
  const scheduledCustomReportTask = createConfiguredScheduledCustomReportCron();
  if (scheduledCustomReportTask) stopScheduledCustomReportCron = () => scheduledCustomReportTask.stop();
  const assetDepreciationTask = createConfiguredAssetDepreciationCron();
  if (assetDepreciationTask) stopAssetDepreciationCron = () => assetDepreciationTask.stop();
  const recurringJournalTask = createConfiguredAccountingRecurringJournalCron();
  if (recurringJournalTask) stopAccountingRecurringJournalCron = () => recurringJournalTask.stop();
  const reservationMaintenanceTask = createConfiguredInventoryReservationMaintenanceCron();
  if (reservationMaintenanceTask) stopInventoryReservationMaintenanceCron = () => reservationMaintenanceTask.stop();
  const receivableReminderTask = createConfiguredReceivableReminderCron();
  if (receivableReminderTask) stopReceivableReminderCron = () => receivableReminderTask.stop();
  const loyaltyPointsExpirationTask = createLoyaltyPointsExpirationJob().start();
  stopLoyaltyPointsExpirationCron = () => loyaltyPointsExpirationTask.stop();
  const customerOrderScheduleTask = createCustomerOrderScheduleJob().start();
  stopCustomerOrderScheduleCron = () => customerOrderScheduleTask.stop();
  const storeTaskReminderTask = createConfiguredStoreTaskReminderCron();
  stopStoreTaskReminderCron = () => storeTaskReminderTask.stop();
  const marketplaceSyncTask = createMarketplaceSyncCron().start();
  stopMarketplaceSyncCron = () => marketplaceSyncTask.stop();
  const webhookDeliveryTask = createWebhookDeliveryCron().start();
  stopWebhookDeliveryCron = () => webhookDeliveryTask.stop();
  const layawayReminderTask = createLayawayReminderCron().start();
  stopLayawayReminderCron = () => layawayReminderTask.stop();
  const databaseBackupTask = databaseBackupService.start();
  stopDatabaseBackup = () => databaseBackupTask.stop();
  const operationsMonitoringTask = operationsMonitoringService.start();
  stopOperationsMonitoring = () => operationsMonitoringTask.stop();
  server.listen(config.PORT, () => logger.info({ port: config.PORT }, 'POS API listening'));
  const supportSlaTimer = setInterval(() => {
    processOverdueSupportTickets().catch((error) => logger.error({ err: error }, 'support ticket SLA monitor failed'));
  }, 60_000);
  supportSlaTimer.unref();

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    healthState.kafkaProducer = false;
    healthState.kafkaConsumer = false;
    stopOutboxPublisher();
    stopDailyReportCron();
    stopScheduledCustomReportCron();
    stopAssetDepreciationCron();
    stopAccountingRecurringJournalCron();
    stopInventoryReservationMaintenanceCron();
    stopReceivableReminderCron();
    stopLoyaltyPointsExpirationCron();
    stopCustomerOrderScheduleCron();
    stopStoreTaskReminderCron();
    stopMarketplaceSyncCron();
    stopWebhookDeliveryCron();
    stopLayawayReminderCron();
    stopDatabaseBackup();
    stopOperationsMonitoring();
    clearInterval(supportSlaTimer);
    await stopEmailWorker();
    await stopNotificationWorker();
    server.close();
    io.close();
    await Promise.allSettled([
      consumer?.disconnect(),
      producer?.disconnect(),
      admin?.disconnect(),
      redis.quit(),
      sequelize.close()
    ]);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch(async (error) => {
  logger.fatal({ err: error }, 'failed to start POS API');
  stopOutboxPublisher();
  stopDailyReportCron();
  stopScheduledCustomReportCron();
  stopAssetDepreciationCron();
  stopAccountingRecurringJournalCron();
  stopInventoryReservationMaintenanceCron();
  stopReceivableReminderCron();
  stopLoyaltyPointsExpirationCron();
  stopCustomerOrderScheduleCron();
  stopMarketplaceSyncCron();
  stopWebhookDeliveryCron();
  stopLayawayReminderCron();
  stopDatabaseBackup();
  stopOperationsMonitoring();
  await stopEmailWorker();
  await stopNotificationWorker();
  await Promise.allSettled([
    consumer?.disconnect(),
    producer?.disconnect(),
    admin?.disconnect(),
    redis.quit(),
    sequelize.close()
  ]);
  process.exitCode = 1;
});
