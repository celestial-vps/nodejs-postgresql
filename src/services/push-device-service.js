import { getApps, initializeApp, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { PushDeviceRepository } from '../repositories/push-device-repository.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const devices = new PushDeviceRepository();
let messagingClient;

function getConfiguredMessagingClient() {
  if (!config.firebaseServiceAccount) return null;
  const app = getApps().find((candidate) => candidate.name === 'retail-pos-notifications')
    ?? initializeApp({
      credential: cert(config.firebaseServiceAccount)
    }, 'retail-pos-notifications');
  return getMessaging(app);
}

export function createPushDeviceService({
  repository = devices,
  messaging = getConfiguredMessagingClient()
} = {}) {
  return {
    async register(userId, input) {
      if (!messaging) throw new AppError(503, 'PUSH_NOT_CONFIGURED', 'Mobile/web push is not configured');
      return repository.register(userId, input);
    },

    remove(userId, token) {
      return repository.remove(userId, token);
    }
  };
}

export function getFirebaseMessaging() {
  messagingClient ??= getConfiguredMessagingClient();
  return messagingClient;
}

const defaultService = createPushDeviceService();
export const registerPushDevice = (...args) => defaultService.register(...args);
export const removePushDevice = (...args) => defaultService.remove(...args);
