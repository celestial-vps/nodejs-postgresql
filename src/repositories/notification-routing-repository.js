import { NotificationDeliveryRule } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
/** Data access for notification delivery rules (event × channel switches). */
export class NotificationRoutingRepository {
  async list() {
    const rows = await NotificationDeliveryRule.findAll({ order: [['eventKey', 'ASC'], ['channel', 'ASC']] });
    return rows.map(plain);
  }
  findRule(eventKey, channel, transaction) {
    return NotificationDeliveryRule.findOne({ where: { eventKey, channel }, attributes: ['active'], transaction }).then(plain);
  }
  /** Returns the updated rule, or null when it does not exist. */
  async setActive(id, active, updatedBy) {
    const [, rows] = await NotificationDeliveryRule.update({ active, updatedBy }, { where: { id }, returning: true });
    return rows.length ? plain(rows[0]) : null;
  }
  /** Creates the missing (event, channel) rules as active; existing rules are left as they are. */
  ensureRules(pairs, transaction) {
    return NotificationDeliveryRule.bulkCreate(pairs.map((pair) => ({ ...pair, active: true })), { ignoreDuplicates: true, transaction });
  }
}
