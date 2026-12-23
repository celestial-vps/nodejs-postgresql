import { NotificationRoutingRepository } from '../repositories/notification-routing-repository.js';
const EVENTS = ['payment.done', 'payment.failed'];
const CHANNELS = ['push', 'whatsapp'];
const repository = new NotificationRoutingRepository();
const ruleDto = (row) => ({ id: row.id, eventKey: row.eventKey, channel: row.channel, active: row.active, updatedAt: row.updatedAt });
export const notificationRoutingService = {
  async list() {
    return (await repository.list()).map(ruleDto);
  },
  /** A missing rule counts as disabled. */
  async isEnabled(eventKey, channel, transaction) {
    const row = await repository.findRule(eventKey, channel, transaction);
    return row?.active === true;
  },
  async update(id, active, actorId) {
    const row = await repository.setActive(id, active, actorId);
    return row ? ruleDto(row) : null;
  },
  async ensureDefaults(transaction) {
    await repository.ensureRules(EVENTS.flatMap((eventKey) => CHANNELS.map((channel) => ({ eventKey, channel }))), transaction);
  }
};
