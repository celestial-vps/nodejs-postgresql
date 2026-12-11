import { createCipheriv, createDecipheriv, createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { loginSso } from './auth-service.js';

const sha = (value) => createHash('sha256').update(value).digest('hex');
const encryptionKey = () => createHash('sha256').update(config.JWT_ACCESS_SECRET).digest();
const encrypt = (value) => {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
};
const decrypt = (value) => {
  const [ivPart, tagPart, dataPart] = String(value).split('.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8'));
};
const parseJson = (value) => { try { return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); } catch { throw new AppError(401, 'SSO_ID_TOKEN_INVALID', 'ID token provider tidak valid'); } };

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000), redirect: 'error', headers: { accept: 'application/json', ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new AppError(502, 'SSO_PROVIDER_ERROR', `Provider SSO menolak request (HTTP ${response.status})`);
  return body;
}

async function verifyIdToken(idToken, provider, nonce) {
  if (typeof idToken !== 'string' || idToken.length > 20000) throw new AppError(401, 'SSO_ID_TOKEN_MISSING', 'Provider tidak mengembalikan ID token yang valid');
  const [encodedHeader, encodedPayload, encodedSignature] = idToken.split('.');
  if (!encodedHeader || !encodedPayload || !encodedSignature) throw new AppError(401, 'SSO_ID_TOKEN_INVALID', 'ID token provider tidak valid');
  const header = parseJson(encodedHeader); const claims = parseJson(encodedPayload);
  if (!['RS256','ES256'].includes(header.alg) || !header.kid) throw new AppError(401, 'SSO_SIGNING_ALGORITHM_INVALID', 'Algoritma signature provider tidak didukung');
  const jwks = await fetchJson(provider.jwksUrl);
  const jwk = jwks.keys?.find((key) => key.kid === header.kid && (!key.use || key.use === 'sig'));
  if (!jwk) throw new AppError(401, 'SSO_SIGNING_KEY_NOT_FOUND', 'Kunci signature provider tidak ditemukan');
  const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
  const data = Buffer.from(`${encodedHeader}.${encodedPayload}`);
  const signature = Buffer.from(encodedSignature, 'base64url');
  const validSignature = header.alg === 'ES256'
    ? verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
    : verify('RSA-SHA256', data, publicKey, signature);
  const now = Math.floor(Date.now() / 1000);
  const audienceValid = claims.aud === provider.clientId || (Array.isArray(claims.aud) && claims.aud.includes(provider.clientId));
  if (!validSignature || claims.iss !== provider.issuer || !audienceValid || claims.nonce !== nonce || Number(claims.exp) <= now || Number(claims.iat) > now + 60) {
    throw new AppError(401, 'SSO_ID_TOKEN_INVALID', 'Validasi signature atau klaim ID token gagal');
  }
  if (claims.azp && claims.azp !== provider.clientId) throw new AppError(401, 'SSO_ID_TOKEN_INVALID', 'Authorized party ID token tidak cocok');
  if (claims.email_verified !== true || typeof claims.email !== 'string' || !claims.sub) throw new AppError(403, 'SSO_EMAIL_UNVERIFIED', 'Provider harus mengirim email terverifikasi dan subject akun');
  return { email: claims.email.trim().toLowerCase(), subject: String(claims.sub).slice(0, 240) };
}

export function createSsoService({ db = sequelize } = {}) {
  const providerFor = (id) => {
    const provider = config.sso.providers?.[id];
    if (!provider) throw new AppError(404, 'SSO_PROVIDER_NOT_CONFIGURED', 'Provider SSO tidak dikonfigurasi');
    return provider;
  };
  const callbackFor = (code) => {
    if (!config.sso.frontendCallbackUrl) throw new AppError(503, 'SSO_FRONTEND_CALLBACK_NOT_CONFIGURED', 'SSO_FRONTEND_CALLBACK_URL belum diatur');
    const url = new URL(config.sso.frontendCallbackUrl); url.searchParams.set('code', code); return url.toString();
  };
  return {
    providers() { return Object.entries(config.sso.providers ?? {}).map(([id, provider]) => ({ id, label: provider.label || id })); },
    async begin(providerId) {
      const provider = providerFor(providerId);
      const state = randomBytes(32).toString('base64url'); const nonce = randomBytes(32).toString('base64url');
      await db.query('DELETE FROM sso_login_states WHERE expires_at<now()');
      await db.query(`INSERT INTO sso_login_states(state_hash,provider,nonce,expires_at) VALUES(:stateHash,:provider,:nonce,now()+interval '10 minutes')`, {
        replacements: { stateHash: sha(state), provider: providerId, nonce }
      });
      const url = new URL(provider.authorizationUrl);
      url.searchParams.set('response_type','code'); url.searchParams.set('client_id',provider.clientId);
      url.searchParams.set('redirect_uri',provider.redirectUri); url.searchParams.set('scope',provider.scopes || 'openid email profile');
      url.searchParams.set('state',state); url.searchParams.set('nonce',nonce);
      return { authorizationUrl: url.toString(), expiresInSeconds: 600 };
    },
    async complete(providerId, query, details = {}) {
      const state = String(query.state ?? '');
      if (!state || state.length > 200) throw new AppError(400, 'SSO_STATE_INVALID', 'State SSO tidak valid');
      const [states] = await db.query(`DELETE FROM sso_login_states WHERE state_hash=:stateHash AND provider=:provider AND expires_at>now()
        RETURNING nonce`, { replacements: { stateHash: sha(state), provider: providerId }, type: QueryTypes.SELECT });
      if (!states.length) throw new AppError(400, 'SSO_STATE_EXPIRED', 'State SSO tidak ditemukan atau sudah kedaluwarsa');
      if (query.error || !query.code) throw new AppError(401, 'SSO_AUTHORIZATION_FAILED', 'Login SSO dibatalkan atau authorization code tidak ada');
      const provider = providerFor(providerId);
      const token = await fetchJson(provider.tokenUrl, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: String(query.code), redirect_uri: provider.redirectUri, client_id: provider.clientId, client_secret: provider.clientSecret }).toString()
      });
      if (!token.id_token) throw new AppError(502, 'SSO_ID_TOKEN_MISSING', 'Provider tidak mengembalikan ID token');
      const identity = await verifyIdToken(token.id_token, provider, states[0].nonce);
      const result = await loginSso({ email: identity.email }, details);
      const exchangeCode = randomBytes(32).toString('base64url');
      await db.query(`DELETE FROM sso_login_results WHERE expires_at<now()`);
      await db.query(`INSERT INTO sso_login_results(code_hash,encrypted_result,expires_at) VALUES(:hash,:result,now()+interval '60 seconds')`, {
        replacements: { hash: sha(exchangeCode), result: encrypt(result) }
      });
      return { redirectUrl: callbackFor(exchangeCode) };
    },
    async exchange(code) {
      if (typeof code !== 'string' || code.length < 32 || code.length > 200) throw new AppError(400, 'SSO_EXCHANGE_CODE_INVALID', 'Kode pertukaran SSO tidak valid');
      const [rows] = await db.query(`DELETE FROM sso_login_results WHERE code_hash=:hash AND expires_at>now() RETURNING encrypted_result`, {
        replacements: { hash: sha(code) }, type: QueryTypes.SELECT
      });
      if (!rows.length) throw new AppError(401, 'SSO_EXCHANGE_CODE_EXPIRED', 'Kode login SSO sudah digunakan atau kedaluwarsa');
      try { return decrypt(rows[0].encrypted_result); } catch { throw new AppError(500, 'SSO_RESULT_DECRYPTION_FAILED', 'Hasil login SSO tidak dapat dibaca'); }
    }
  };
}

export const ssoService = createSsoService();
