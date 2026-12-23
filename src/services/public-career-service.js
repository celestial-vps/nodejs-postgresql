import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { PublicCareerRepository } from '../repositories/public-career-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
const repository = new PublicCareerRepository();
/** Only the hash of the tracking token is stored; the token itself is shown to the applicant once. */
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const newReference = () => `APP-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6).toUpperCase()}`;
export const publicCareerService = {
  listOpenings() {
    return repository.listPublishedOpenings();
  },
  async apply(input) {
    const trackingToken = randomBytes(32).toString('base64url');
    const reference = newReference();
    return transactions.run(async (transaction) => {
      if (!await repository.findPublishedOpening(input.openingId, transaction)) {
        throw new AppError(404, 'CAREER_OPENING_NOT_AVAILABLE', 'Lowongan tidak tersedia atau sudah ditutup');
      }
      if (await repository.hasApplied(input.openingId, input.email, transaction)) {
        throw new AppError(409, 'CAREER_APPLICATION_DUPLICATE', 'Email ini sudah pernah melamar untuk lowongan tersebut');
      }
      const candidate = await repository.createApplication({
        openingId: input.openingId, fullName: input.fullName, email: input.email.toLowerCase(), phone: input.phone ?? null,
        publicApplicationReference: reference, applicationTokenHash: tokenHash(trackingToken)
      }, transaction);
      return { reference, trackingToken, appliedAt: candidate.appliedAt };
    });
  },
  async track(token) {
    const candidate = await repository.findApplicationByTokenHash(tokenHash(token));
    if (!candidate) throw new AppError(404, 'CAREER_APPLICATION_NOT_FOUND', 'Data lamaran tidak ditemukan');
    return { reference: candidate.publicApplicationReference, stage: candidate.stage, appliedAt: candidate.appliedAt, openingTitle: candidate.opening?.title ?? null };
  }
};
