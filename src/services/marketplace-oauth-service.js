import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { decryptMarketplaceToken, encryptMarketplaceToken } from './marketplace-oauth-crypto.js';

const supported = new Set(['tokopedia', 'shopee', 'tiktok_shop', 'lazada']);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const appFor = (channel) => {
  const app = config.marketplace.applications?.[channel];
  if (!app?.appKey || !app?.appSecret || !app?.redirectUri) {
    throw new AppError(503, 'MARKETPLACE_APP_NOT_CONFIGURED', `Konfigurasi aplikasi ${channel} belum lengkap di MARKETPLACE_APPLICATIONS_JSON`);
  }
  return app;
};
const urlWith = (base, entries) => {
  const url = new URL(base);
  for (const [name, value] of Object.entries(entries)) if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value));
  return url.toString();
};
function tikTokSign(path, params, body, secret) {
  const queryPart = Object.keys(params).filter((key) => !['sign', 'access_token'].includes(key)).sort()
    .map((key) => `${key}${params[key]}`).join('');
  const source = `${secret}${path}${queryPart}${body ?? ''}${secret}`;
  return createHmac('sha256', secret).update(source).digest('hex');
}
const fetchJson = async (url, options = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.marketplace.timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new AppError(response.status >= 500 ? 502 : 400, 'MARKETPLACE_OAUTH_FAILED', body.message ?? body.error_description ?? `Provider mengembalikan HTTP ${response.status}`);
      error.retryable = response.status === 429 || response.status >= 500;
      throw error;
    }
    return body;
  } catch (error) {
    if (error.name === 'AbortError') throw new AppError(504, 'MARKETPLACE_OAUTH_TIMEOUT', 'Provider marketplace melewati batas waktu respons');
    throw error;
  } finally { clearTimeout(timeout); }
};

function authorizationUrl(channel, app, state) {
  if (channel === 'shopee') {
    return urlWith(app.authorizeUrl ?? 'https://open.shopee.com/auth', {
      partner_id: app.appKey, auth_type: 'seller', redirect_uri: app.redirectUri, response_type: 'code', state
    });
  }
  if (channel === 'lazada') {
    return urlWith(app.authorizeUrl ?? 'https://auth.lazada.com/oauth/authorize', {
      response_type: 'code', force_auth: 'true', redirect_uri: app.redirectUri, client_id: app.appKey, state
    });
  }
  if (channel === 'tiktok_shop' || channel === 'tokopedia') {
    if (!app.serviceId) throw new AppError(503, 'TIKTOK_SERVICE_ID_REQUIRED', 'serviceId wajib diisi untuk otorisasi Seller Center TikTok Shop by Tokopedia');
    return urlWith(app.authorizeUrl ?? 'https://services.tiktokshop.com/open/authorize', { service_id: app.serviceId, state });
  }
  throw new AppError(400, 'MARKETPLACE_CHANNEL_UNSUPPORTED', 'Kanal marketplace tidak didukung');
}

async function exchangeToken(channel, app, query) {
  const code = query.code ?? query.auth_code;
  if (!code) throw new AppError(400, 'MARKETPLACE_AUTH_CODE_REQUIRED', 'Callback provider tidak mengirim authorization code');
  if (channel === 'shopee') {
    if (!/^\d+$/.test(String(query.shop_id ?? ''))) throw new AppError(400, 'MARKETPLACE_SHOP_ID_REQUIRED', 'Callback Shopee tidak mengirim shop_id yang valid');
    const path = '/api/v2/auth/token/get';
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = createHmac('sha256', app.appSecret).update(`${app.appKey}${path}${timestamp}`).digest('hex');
    const response = await fetchJson(urlWith(app.apiBaseUrl ?? 'https://partner.shopeemobile.com', { partner_id: app.appKey, timestamp, sign }), {
      method: 'POST', body: JSON.stringify({ code, shop_id: Number(query.shop_id), partner_id: Number(app.appKey) })
    });
    if (!response.access_token || !response.refresh_token) throw new AppError(502, 'MARKETPLACE_TOKEN_RESPONSE_INVALID', 'Respons token Shopee tidak lengkap');
    return { accessToken: response.access_token, refreshToken: response.refresh_token, expiresIn: response.expire_in, storeId: String(query.shop_id), scopes: [] };
  }
  if (channel === 'lazada') {
    const path = '/auth/token/create';
    const params = { app_key: app.appKey, timestamp: String(Date.now()), sign_method: 'sha256', code };
    const signBase = path + Object.keys(params).sort().map((name) => `${name}${params[name]}`).join('');
    params.sign = createHmac('sha256', app.appSecret).update(signBase).digest('hex').toUpperCase();
    const response = await fetchJson(urlWith(app.tokenUrl ?? 'https://auth.lazada.com/rest/auth/token/create', params), { method: 'POST' });
    const data = response.data ?? response;
    if (!data.access_token || !data.refresh_token) throw new AppError(502, 'MARKETPLACE_TOKEN_RESPONSE_INVALID', 'Respons token Lazada tidak lengkap');
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresIn: Number(data.expires_in), refreshExpiresIn: Number(data.refresh_expires_in), storeId: String(data.account ?? data.account_id ?? ''), scopes: [] };
  }
  if (channel === 'tiktok_shop' || channel === 'tokopedia') {
    const tokenUrl = app.tokenUrl ?? 'https://auth.tiktok-shops.com/api/v2/token/get';
    const response = await fetchJson(urlWith(tokenUrl, { app_key: app.appKey, app_secret: app.appSecret, auth_code: code, grant_type: 'authorized_code' }));
    if (Number(response.code) !== 0 || !response.data?.access_token || !response.data?.refresh_token) {
      throw new AppError(502, 'MARKETPLACE_TOKEN_RESPONSE_INVALID', response.message ?? 'Respons token Seller Center tidak lengkap');
    }
    let storeId = '';
    try {
      const path = '/authorization/202309/shops';
      const params = { app_key: app.appKey, timestamp: Math.floor(Date.now() / 1000) };
      params.sign = tikTokSign(path, params, '', app.appSecret);
      const shopResponse = await fetchJson(urlWith(`${app.apiBaseUrl ?? 'https://open-api.tiktokglobalshop.com'}${path}`, params), {
        headers: { 'x-tts-access-token': response.data.access_token }
      });
      const shop = shopResponse.data?.shops?.[0];
      if (Number(shopResponse.code) === 0 && (shop?.cipher || shop?.shop_cipher)) storeId = String(shop.cipher ?? shop.shop_cipher);
    } catch {
      // Keep the authorization even when the optional shop lookup scope is not granted yet.
    }
    return { accessToken: response.data.access_token, refreshToken: response.data.refresh_token, expiresIn: Number(response.data.access_token_expire_in), refreshExpiresIn: Number(response.data.refresh_token_expire_in), storeId, scopes: response.data.granted_scopes ?? [] };
  }
  throw new AppError(400, 'MARKETPLACE_CHANNEL_UNSUPPORTED', 'Kanal marketplace tidak didukung');
}

async function refreshTokens(channel, app, credentials) {
  if (!credentials.refreshToken) throw new AppError(409, 'MARKETPLACE_REFRESH_TOKEN_MISSING', 'Refresh token marketplace tidak tersedia; hubungkan ulang toko');
  if (channel === 'shopee') {
    if (!credentials.storeId) throw new AppError(409, 'MARKETPLACE_STORE_ID_MISSING', 'ID toko Shopee tidak tersedia; hubungkan ulang toko');
    const path = '/api/v2/auth/access_token/get';
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = createHmac('sha256', app.appSecret).update(`${app.appKey}${path}${timestamp}`).digest('hex');
    const response = await fetchJson(urlWith(app.apiBaseUrl ?? 'https://partner.shopeemobile.com', { partner_id: app.appKey, timestamp, sign }), {
      method: 'POST', body: JSON.stringify({ refresh_token: credentials.refreshToken, shop_id: Number(credentials.storeId), partner_id: Number(app.appKey) })
    });
    if (!response.access_token || !response.refresh_token) throw new AppError(502, 'MARKETPLACE_REFRESH_RESPONSE_INVALID', 'Respons refresh Shopee tidak lengkap');
    return { accessToken: response.access_token, refreshToken: response.refresh_token, expiresIn: Number(response.expire_in), storeId: String(credentials.storeId), scopes: [] };
  }
  if (channel === 'lazada') {
    const path = '/auth/token/refresh';
    const params = { app_key: app.appKey, timestamp: String(Date.now()), sign_method: 'sha256', refresh_token: credentials.refreshToken };
    const base = path + Object.keys(params).sort().map((name) => `${name}${params[name]}`).join('');
    params.sign = createHmac('sha256', app.appSecret).update(base).digest('hex').toUpperCase();
    const response = await fetchJson(urlWith(app.tokenUrl ?? 'https://auth.lazada.com/rest/auth/token/refresh', params), { method: 'POST' });
    const data = response.data ?? response;
    if (!data.access_token || !data.refresh_token) throw new AppError(502, 'MARKETPLACE_REFRESH_RESPONSE_INVALID', 'Respons refresh Lazada tidak lengkap');
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresIn: Number(data.expires_in), refreshExpiresIn: Number(data.refresh_expires_in), storeId: String(data.account ?? data.account_id ?? credentials.storeId ?? ''), scopes: [] };
  }
  const tokenUrl = app.refreshUrl ?? 'https://auth.tiktok-shops.com/api/v2/token/refresh';
  const response = await fetchJson(urlWith(tokenUrl, { app_key: app.appKey, app_secret: app.appSecret, refresh_token: credentials.refreshToken, grant_type: 'refresh_token' }));
  if (Number(response.code) !== 0 || !response.data?.access_token || !response.data?.refresh_token) {
    throw new AppError(502, 'MARKETPLACE_REFRESH_RESPONSE_INVALID', response.message ?? 'Respons refresh TikTok Shop tidak lengkap');
  }
  return { accessToken: response.data.access_token, refreshToken: response.data.refresh_token, expiresIn: Number(response.data.access_token_expire_in), refreshExpiresIn: Number(response.data.refresh_token_expire_in), storeId: credentials.storeId ?? '', scopes: response.data.granted_scopes ?? [] };
}

export function createMarketplaceOAuthService({ db = sequelize } = {}) {
  return {
    async begin({ channel, storeKey = 'default', userId }) {
      if (!supported.has(channel)) throw new AppError(400, 'MARKETPLACE_CHANNEL_UNSUPPORTED', 'OAuth tersedia untuk Tokopedia/TikTok Shop, Shopee, dan Lazada');
      if (Buffer.from(config.marketplace.tokenEncryptionKey ?? '', 'base64').length !== 32) {
        throw new AppError(503, 'MARKETPLACE_TOKEN_ENCRYPTION_UNAVAILABLE', 'Atur MARKETPLACE_TOKEN_ENCRYPTION_KEY sebelum menghubungkan toko');
      }
      if (!storeKey || storeKey.length > 120) throw new AppError(400, 'MARKETPLACE_STORE_KEY_INVALID', 'Identitas toko tidak valid');
      const app = appFor(channel);
      const state = randomBytes(32).toString('base64url');
      const url = authorizationUrl(channel, app, state);
      await db.query('DELETE FROM marketplace_oauth_states WHERE expires_at < now()', { type: QueryTypes.DELETE });
      await db.query(`INSERT INTO marketplace_oauth_states(state_hash,channel,store_key,created_by,expires_at)
        VALUES(:stateHash,:channel,:storeKey,:userId,now()+interval '10 minutes')`, {
        replacements: { stateHash: hash(state), channel, storeKey, userId }
      });
      return { authorizationUrl: url, expiresInSeconds: 600 };
    },
    async complete({ channel, state, query }) {
      if (!supported.has(channel) || !state || state.length > 200) throw new AppError(400, 'MARKETPLACE_OAUTH_STATE_INVALID', 'State OAuth tidak valid');
      const [pending] = await db.query(`DELETE FROM marketplace_oauth_states WHERE state_hash=:stateHash AND channel=:channel AND expires_at>now()
        RETURNING store_key AS "storeKey",created_by AS "createdBy"`, {
        replacements: { stateHash: hash(state), channel }, type: QueryTypes.SELECT
      });
      if (!pending) throw new AppError(400, 'MARKETPLACE_OAUTH_STATE_EXPIRED', 'State OAuth tidak ditemukan atau sudah kedaluwarsa');
      if (query.error || query.error_description) throw new AppError(400, 'MARKETPLACE_AUTH_DENIED', String(query.error_description ?? query.error).slice(0, 300));
      const tokens = await exchangeToken(channel, appFor(channel), query);
      const now = Date.now();
      const expiresAt = tokens.expiresIn > 0 ? new Date(now + tokens.expiresIn * 1000) : null;
      const refreshExpiresAt = tokens.refreshExpiresIn > 0 ? new Date(now + tokens.refreshExpiresIn * 1000) : null;
      await db.query(`INSERT INTO marketplace_provider_connections(id,channel,store_key,provider,external_store_id,access_token_ciphertext,
        refresh_token_ciphertext,access_token_expires_at,refresh_token_expires_at,granted_scopes,status,connected_by)
        VALUES(:id,:channel,:storeKey,:provider,:storeId,:accessToken,:refreshToken,:expiresAt,:refreshExpiresAt,:scopes,'active',:connectedBy)
        ON CONFLICT(channel,store_key) DO UPDATE SET provider=EXCLUDED.provider,external_store_id=EXCLUDED.external_store_id,
          access_token_ciphertext=EXCLUDED.access_token_ciphertext,refresh_token_ciphertext=EXCLUDED.refresh_token_ciphertext,
          access_token_expires_at=EXCLUDED.access_token_expires_at,refresh_token_expires_at=EXCLUDED.refresh_token_expires_at,
          granted_scopes=EXCLUDED.granted_scopes,status='active',last_error=NULL,connected_by=EXCLUDED.connected_by,connected_at=now(),updated_at=now()`, {
        replacements: { id: randomUUID(), channel, storeKey: pending.storeKey, provider: channel, storeId: tokens.storeId || query.shop_id || null,
          accessToken: encryptMarketplaceToken(tokens.accessToken), refreshToken: encryptMarketplaceToken(tokens.refreshToken),
          expiresAt, refreshExpiresAt, scopes: tokens.scopes, connectedBy: pending.createdBy }
      });
      return { channel, storeKey: pending.storeKey, storeId: tokens.storeId || query.shop_id || null, status: 'active', expiresAt };
    },
    async list() {
      return db.query(`SELECT channel,store_key AS "storeKey",provider,external_store_id AS "storeId",granted_scopes AS scopes,
        status,access_token_expires_at AS "accessTokenExpiresAt",refresh_token_expires_at AS "refreshTokenExpiresAt",
        last_error AS "lastError",connected_at AS "connectedAt",updated_at AS "updatedAt"
        FROM marketplace_provider_connections ORDER BY channel,store_key`, { type: QueryTypes.SELECT });
    },
    async disconnect({ channel, storeKey = 'default' }) {
      if (!supported.has(channel)) throw new AppError(400, 'MARKETPLACE_CHANNEL_UNSUPPORTED', 'Kanal marketplace tidak didukung');
      if (!storeKey || storeKey.length > 120) throw new AppError(400, 'MARKETPLACE_STORE_KEY_INVALID', 'Identitas toko tidak valid');
      const [, meta] = await db.query(`UPDATE marketplace_provider_connections SET status='revoked',access_token_ciphertext='',refresh_token_ciphertext=NULL,updated_at=now()
        WHERE channel=:channel AND store_key=:storeKey`, { replacements: { channel, storeKey } });
      if (!meta?.rowCount) throw new AppError(404, 'MARKETPLACE_CONNECTION_NOT_FOUND', 'Koneksi toko tidak ditemukan');
      return { channel, storeKey, status: 'revoked' };
    },
    async getCredentials({ channel, storeKey = 'default' }) {
      const [row] = await db.query(`SELECT external_store_id AS "storeId",access_token_ciphertext AS "accessTokenCiphertext",
        refresh_token_ciphertext AS "refreshTokenCiphertext",access_token_expires_at AS "accessTokenExpiresAt",status
        FROM marketplace_provider_connections WHERE channel=:channel AND store_key=:storeKey`, {
        replacements: { channel, storeKey }, type: QueryTypes.SELECT
      });
      if (!row || row.status !== 'active') throw new AppError(409, 'MARKETPLACE_NOT_CONNECTED', `Toko ${channel}/${storeKey} belum terhubung`);
      if (row.accessTokenExpiresAt && new Date(row.accessTokenExpiresAt).getTime() <= Date.now()) {
        const app = appFor(channel);
        const tokens = await refreshTokens(channel, app, {
          storeId: row.storeId,
          refreshToken: row.refreshTokenCiphertext ? decryptMarketplaceToken(row.refreshTokenCiphertext) : null
        });
        const expiresAt = tokens.expiresIn > 0 ? new Date(Date.now() + tokens.expiresIn * 1000) : null;
        const refreshExpiresAt = tokens.refreshExpiresIn > 0 ? new Date(Date.now() + tokens.refreshExpiresIn * 1000) : null;
        await db.query(`UPDATE marketplace_provider_connections SET external_store_id=:storeId,access_token_ciphertext=:accessToken,
          refresh_token_ciphertext=:refreshToken,access_token_expires_at=:expiresAt,refresh_token_expires_at=:refreshExpiresAt,
          granted_scopes=:scopes,status='active',last_error=NULL,updated_at=now() WHERE channel=:channel AND store_key=:storeKey`, {
          replacements: { channel, storeKey, storeId: tokens.storeId || row.storeId,
            accessToken: encryptMarketplaceToken(tokens.accessToken), refreshToken: encryptMarketplaceToken(tokens.refreshToken), expiresAt, refreshExpiresAt, scopes: tokens.scopes }
        });
        return { storeId: tokens.storeId || row.storeId, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
      }
      return { storeId: row.storeId, accessToken: decryptMarketplaceToken(row.accessTokenCiphertext), refreshToken: row.refreshTokenCiphertext ? decryptMarketplaceToken(row.refreshTokenCiphertext) : null };
    }
  };
}

export const marketplaceOAuthService = createMarketplaceOAuthService();
