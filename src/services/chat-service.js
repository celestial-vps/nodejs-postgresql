import { ChatRepository } from '../repositories/chat-repository.js';
import { AppError } from '../utils/errors.js';

const messages = new ChatRepository();

export async function listMessages({ limit, before }) {
  return messages.findPage({ limit, before });
}

export async function createMessage(user, message) {
  const normalized = message.trim();
  if (!normalized || normalized.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(normalized)) {
    throw new AppError(400, 'INVALID_MESSAGE', 'Message must contain 1-2000 printable characters');
  }
  return messages.create({ userId: user.id, userName: user.name, message: normalized });
}
