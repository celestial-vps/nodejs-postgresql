import { PushDevice } from '../config/models.js';

export class PushDeviceRepository {
  async register(userId, { token, platform }) {
    const existing = await PushDevice.findOne({ where: { token } });
    if (existing) {
      await existing.update({ userId, platform, active: true, lastUsedAt: new Date() });
      return existing;
    }
    return PushDevice.create({ userId, token, platform, active: true, lastUsedAt: new Date() });
  }

  async remove(userId, token) {
    const [count] = await PushDevice.destroy({ where: { userId, token } });
    return count > 0;
  }

  findActiveByUser(userId) {
    return PushDevice.findAll({
      attributes: ['id', 'token'],
      where: { userId, active: true }
    });
  }

  async deactivate(id) {
    await PushDevice.update({ active: false }, { where: { id } });
  }
}
