import { MfaRecoveryCode } from '../config/models.js';

export class MfaRecoveryCodeRepository {
  countUnused(userId) {
    return MfaRecoveryCode.count({ where: { userId, usedAt: null } });
  }

  async consume(userId, codeHash) {
    if (!codeHash) return false;
    const [count] = await MfaRecoveryCode.update(
      { usedAt: new Date() },
      { where: { userId, codeHash, usedAt: null } }
    );
    return count === 1;
  }

  async replaceForUser(userId, codeHashes, transaction) {
    await MfaRecoveryCode.destroy({ where: { userId }, transaction });
    await MfaRecoveryCode.bulkCreate(codeHashes.map((codeHash) => ({ userId, codeHash })), { transaction });
  }
}
