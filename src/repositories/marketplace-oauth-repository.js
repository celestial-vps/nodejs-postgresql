import { Op, fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { MarketplaceOauthState, MarketplaceProviderConnection } from '../config/models.js';

const STATE_TTL_MS = 10 * 60 * 1000;

/**
 * Data access of marketplace-oauth-service.js: pending OAuth states and stored provider connections.
 * Methods are named after the service method that uses them.
 */
export class MarketplaceOauthRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  beginDeleteMarketplaceOauthStates(params = {}, transaction = undefined) {
    return MarketplaceOauthState.destroy({ where: { expiresAt: { [Op.lt]: fn('now') } }, transaction });
  }
  beginInsertMarketplaceOauthStates(params = {}, transaction = undefined) {
    return MarketplaceOauthState.create({
      stateHash: params.stateHash, channel: params.channel, storeKey: params.storeKey, createdBy: params.userId,
      expiresAt: new Date(Date.now() + STATE_TTL_MS)
    }, { transaction });
  }
  /**
   * Consumes a pending state exactly once: returns `[{ storeKey, createdBy }]` only to the caller whose delete removed
   * the row, so two concurrent callbacks with the same state cannot both succeed. Expired states return `[]`.
   */
  async completeDeleteMarketplaceOauthStates(params = {}, transaction = undefined) {
    const where = { stateHash: params.stateHash, channel: params.channel, expiresAt: { [Op.gt]: fn('now') } };
    const pending = await MarketplaceOauthState.findOne({ attributes: ['storeKey', 'createdBy'], where, raw: true, transaction });
    if (!pending) return [];
    const removed = await MarketplaceOauthState.destroy({ where, transaction });
    return removed === 1 ? [pending] : [];
  }
  /** Creates the connection for (channel, storeKey) or replaces the tokens of the existing one, keeping its id. */
  completeInsertMarketplaceProviderConnections(params = {}, transaction = undefined) {
    return MarketplaceProviderConnection.bulkCreate([{
      id: params.id, channel: params.channel, storeKey: params.storeKey, provider: params.provider,
      externalStoreId: params.storeId, accessTokenCiphertext: params.accessToken, refreshTokenCiphertext: params.refreshToken,
      accessTokenExpiresAt: params.expiresAt, refreshTokenExpiresAt: params.refreshExpiresAt, grantedScopes: params.scopes ?? [],
      status: 'active', lastError: null, connectedBy: params.connectedBy, connectedAt: new Date()
    }], {
      conflictAttributes: ['channel', 'storeKey'],
      updateOnDuplicate: ['provider', 'externalStoreId', 'accessTokenCiphertext', 'refreshTokenCiphertext', 'accessTokenExpiresAt',
        'refreshTokenExpiresAt', 'grantedScopes', 'status', 'lastError', 'connectedBy', 'connectedAt', 'updatedAt'],
      transaction
    });
  }
  list(params = {}, transaction = undefined) {
    return MarketplaceProviderConnection.findAll({ attributes: ['channel', 'storeKey', 'provider', ['external_store_id', 'storeId'], ['granted_scopes', 'scopes'], 'status', 'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'lastError', 'connectedAt', 'updatedAt'], order: [['channel', 'ASC'], ['storeKey', 'ASC']], raw: true, transaction });
  }
  /** Revokes a connection and wipes its tokens; resolves to `[affectedRows]`. */
  disconnect(params = {}, transaction = undefined) {
    return MarketplaceProviderConnection.update(
      { status: 'revoked', accessTokenCiphertext: '', refreshTokenCiphertext: null },
      { where: { channel: params.channel, storeKey: params.storeKey }, transaction }
    );
  }
  getCredentialsMarketplaceProviderConnections(params = {}, transaction = undefined) {
    return MarketplaceProviderConnection.findAll({ attributes: [['external_store_id', 'storeId'], 'accessTokenCiphertext', 'refreshTokenCiphertext', 'accessTokenExpiresAt', 'status'], where: { channel: params.channel, storeKey: params.storeKey }, raw: true, transaction });
  }
  getCredentialsUpdateMarketplaceProviderConnections(params = {}, transaction = undefined) {
    return MarketplaceProviderConnection.update({
      externalStoreId: params.storeId, accessTokenCiphertext: params.accessToken, refreshTokenCiphertext: params.refreshToken,
      accessTokenExpiresAt: params.expiresAt, refreshTokenExpiresAt: params.refreshExpiresAt, grantedScopes: params.scopes ?? [],
      status: 'active', lastError: null
    }, { where: { channel: params.channel, storeKey: params.storeKey }, transaction });
  }
}
