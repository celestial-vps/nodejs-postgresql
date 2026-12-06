import { Op } from 'sequelize';
import { ChatMessage } from '../config/models.js';

export class ChatRepository {
  create(values) {
    return ChatMessage.create(values);
  }

  findPage({ limit, before }) {
    return ChatMessage.findAll({
      where: before ? { createdAt: { [Op.lt]: before } } : undefined,
      order: [['createdAt', 'DESC']],
      limit
    });
  }
}
