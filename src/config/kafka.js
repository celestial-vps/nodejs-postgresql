import { Kafka, logLevel } from 'kafkajs';
import { config } from './env.js';

export const PAYMENT_TOPIC = 'pos.payment.requested';

export const kafka = new Kafka({
  clientId: config.KAFKA_CLIENT_ID,
  brokers: config.kafkaBrokers,
  logLevel: logLevel.NOTHING
});
