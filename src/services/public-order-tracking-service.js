import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PublicOrderTrackingRepository } from '../repositories/public-order-tracking-repository.js';
const sqlRepository = new PublicOrderTrackingRepository();

const hash = (token) => createHash('sha256').update(token).digest('hex');

export const publicOrderTrackingService = {
  async getQueueEstimate(branchId) {
    const [row] = await sqlRepository.getQueueEstimate({ branchId });
    if (!row) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    return row;
  },
  async createLink({ saleId, createdBy }) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await sqlRepository.createLink({ id: randomUUID(), saleId, tokenHash: hash(token), expiresAt, createdBy });
    return { token, expiresAt };
  },
  async getStatus(token) {
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(String(token ?? ''))) throw new AppError(404, 'TRACKING_NOT_FOUND', 'Tautan pelacakan tidak ditemukan atau sudah kedaluwarsa');
    const [row] = await sqlRepository.getStatus({ tokenHash: hash(token) });
    if (!row) throw new AppError(404, 'TRACKING_NOT_FOUND', 'Tautan pelacakan tidak ditemukan atau sudah kedaluwarsa');
    return row;
  }
};
