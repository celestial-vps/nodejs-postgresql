import { Kafka, logLevel } from 'kafkajs';
import { config } from './env.js';

export const PAYMENT_TOPIC = 'pos.payment.requested';
/** Messages the payment consumer could not process after its retries. */
export const PAYMENT_DEAD_LETTER_TOPIC = `${PAYMENT_TOPIC}.dlt`;
/** A POS sale settled successfully; accounting posts its journal from this event. */
export const SALE_COMPLETED_TOPIC = 'pos.order.completed';
export const SALE_COMPLETED_DEAD_LETTER_TOPIC = `${SALE_COMPLETED_TOPIC}.dlt`;
/** Outbox `event_type` → Kafka topic. Events with an unknown type are parked as dead by the publisher. */
export const OUTBOX_EVENT_TOPICS = Object.freeze({
  'payment.requested': PAYMENT_TOPIC,
  'pos.order.completed': SALE_COMPLETED_TOPIC
});

export const kafka = new Kafka({
  clientId: config.KAFKA_CLIENT_ID,
  brokers: config.kafkaBrokers,
  logLevel: logLevel.NOTHING
});
