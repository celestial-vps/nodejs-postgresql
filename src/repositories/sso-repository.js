import { Op, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { SsoLoginState, SsoLoginResult } from '../config/models.js';
/**
 * SQL of sso-service.js, moved here unchanged. Each method runs one statement and returns its rows.
 * Methods are named after the service method that uses them.
 */
export class SsoRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  beginDeleteSsoLoginStates(params = {}, transaction = undefined) {
    return SsoLoginState.destroy({ where: { expiresAt: { [Op.lt]: fn('now') } }, transaction });
  }
  /** Resolves to `[[], { rowCount: 1 }]` like the untyped INSERT it replaced. The state lives 10 minutes. */
  beginInsertSsoLoginStates(params = {}, transaction = undefined) {
    return SsoLoginState.create({
      stateHash: params.stateHash, provider: params.provider, nonce: params.nonce, expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    }, { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  /**
   * Consumes an unexpired state exactly once: `[{ nonce }]` only for the caller whose delete removed the row, so two
   * concurrent callbacks with the same state cannot both succeed; `[]` otherwise.
   */
  async completeDeleteSsoLoginStates(params = {}, transaction = undefined) {
    const where = { stateHash: params.stateHash, provider: params.provider, expiresAt: { [Op.gt]: fn('now') } };
    const state = await SsoLoginState.findOne({ attributes: ['nonce'], where, raw: true, transaction });
    if (!state) return [];
    const removed = await SsoLoginState.destroy({ where, transaction });
    return removed === 1 ? [state] : [];
  }
  completeDeleteSsoLoginResults(params = {}, transaction = undefined) {
    return SsoLoginResult.destroy({ where: { expiresAt: { [Op.lt]: fn('now') } }, transaction });
  }
  /** Resolves to `[[], { rowCount: 1 }]` like the untyped INSERT it replaced. The result lives 60 seconds. */
  completeInsertSsoLoginResults(params = {}, transaction = undefined) {
    return SsoLoginResult.create({
      codeHash: params.hash, encryptedResult: params.result, expiresAt: new Date(Date.now() + 60 * 1000)
    }, { transaction }).then(() => [[], { rowCount: 1 }]);
  }
  /** Consumes an unexpired one-time code exactly once: `[{ encrypted_result }]` or `[]`. */
  async exchange(params = {}, transaction = undefined) {
    const where = { codeHash: params.hash, expiresAt: { [Op.gt]: fn('now') } };
    const result = await SsoLoginResult.findOne({ attributes: [['encrypted_result', 'encrypted_result']], where, raw: true, transaction });
    if (!result) return [];
    const removed = await SsoLoginResult.destroy({ where, transaction });
    return removed === 1 ? [result] : [];
  }
}
