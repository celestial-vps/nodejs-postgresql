import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { redis } from '../config/redis.js';
import { config } from '../config/env.js';
import { UserRepository } from '../repositories/user-repository.js';
import { MfaRecoveryCodeRepository } from '../repositories/mfa-recovery-code-repository.js';
import { UserRoleRepository } from '../repositories/user-role-repository.js';
import { AppError } from '../utils/errors.js';
import { authDto } from '../dto/auth-dto.js';
import { userDto } from '../mappers/user-mapper.js';
import { createTotpUri, generateTotpSecret, verifyTotpCode } from './totp.js';
import { decryptMfaSecret, encryptMfaSecret } from './mfa-secret-crypto.js';
import { generateMfaRecoveryCodes, hashMfaRecoveryCode } from './mfa-recovery-codes.js';
import { transactions } from '../repositories/transaction-manager.js';
import { records } from '../repositories/record-repository.js';

const users = new UserRepository();
const recoveryCodes = new MfaRecoveryCodeRepository();
const roles = new UserRoleRepository();
const accessTokenDigest = (token) => createHash('sha256').update(token).digest('hex');
const refreshDigest = (token) => createHash('sha256').update(token).digest('hex');

async function getActiveRoleCode(user) {
  if (user.roleId) {
    const role = await roles.findById(user.roleId);
    if (role?.active) return role.code;
  }
  const legacyRole = await roles.findActiveByCode(user.role);
  return legacyRole?.code ?? null;
}

function userWithRole(user, role) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role,
    active: user.active,
    authVersion: Number(user.authVersion ?? 0)
  };
}

const rotateScript = `
local current = redis.call('GET', KEYS[1])
if current == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
  return 1
end
if redis.call('EXISTS', KEYS[2]) == 1 then
  redis.call('DEL', KEYS[1])
  return -1
end
return 0
`;

async function execPipeline(pipeline) {
  const results = await pipeline.exec();
  const failed = results?.find(([error]) => error);
  if (failed) throw failed[0];
}

async function revokeSession(sessionId) {
  const setKey = `access-session:${sessionId}`;
  const userId = await redis.get(`session-user:${sessionId}`);
  const digests = await redis.smembers(setKey);
  const pipeline = redis.pipeline();
  for (const digest of digests) pipeline.del(`access:${digest}`);
  if (userId) pipeline.srem(`user-sessions:${userId}`, sessionId);
  pipeline.del(setKey, `refresh:${sessionId}`, `session-user:${sessionId}`, `session-meta:${sessionId}`);
  await execPipeline(pipeline);
}

async function issueAccessToken(user, sessionId) {
  const token = jwt.sign(
    { sub: user.id, role: user.role, sid: sessionId, ver: user.authVersion ?? 0 },
    config.JWT_ACCESS_SECRET,
    { expiresIn: config.JWT_ACCESS_TTL, jwtid: randomUUID(), issuer: 'retail-pos' }
  );
  const { exp } = jwt.decode(token);
  const digest = accessTokenDigest(token);
  const ttl = Math.max(1, exp - Math.floor(Date.now() / 1000));
  const pipeline = redis.pipeline();
  pipeline.set(`access:${digest}`, sessionId, 'EX', ttl);
  pipeline.sadd(`access-session:${sessionId}`, digest);
  pipeline.expire(`access-session:${sessionId}`, ttl);
  await execPipeline(pipeline);
  return token;
}

function createRefreshToken(sessionId) {
  return `${sessionId}.${randomBytes(32).toString('base64url')}`;
}

function parseRefreshToken(token) {
  const [sessionId, secret, ...extra] = token.split('.');
  if (!sessionId || !secret || extra.length || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }
  return sessionId;
}

async function createSession(user, details = {}) {
  const sessionId = randomUUID();
  const refreshToken = createRefreshToken(sessionId);
  const metadata = {
    createdAt: new Date().toISOString(),
    userAgent: typeof details.userAgent === 'string' ? details.userAgent.slice(0, 500) : null,
    ipAddress: typeof details.ipAddress === 'string' ? details.ipAddress.slice(0, 64) : null,
    authVersion: user.authVersion ?? 0
  };
  const pipeline = redis.pipeline();
  pipeline.set(`refresh:${sessionId}`, refreshDigest(refreshToken), 'EX', config.REFRESH_TOKEN_TTL_SECONDS);
  pipeline.set(`session-user:${sessionId}`, user.id, 'EX', config.REFRESH_TOKEN_TTL_SECONDS);
  pipeline.set(`session-meta:${sessionId}`, JSON.stringify(metadata), 'EX', config.REFRESH_TOKEN_TTL_SECONDS);
  pipeline.sadd(`user-sessions:${user.id}`, sessionId);
  pipeline.expire(`user-sessions:${user.id}`, config.REFRESH_TOKEN_TTL_SECONDS);
  await execPipeline(pipeline);
  return {
    accessToken: await issueAccessToken(user, sessionId),
    refreshToken
  };
}

export async function login({ email, password }, details = {}) {
  const user = await users.findByEmail(email);
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  const roleCode = await getActiveRoleCode(user);
  if (!roleCode) throw new AppError(403, 'ROLE_INACTIVE', 'Your role is inactive');
  const sessionUser = userWithRole(user, roleCode);
  if (user.mfaEnabled) {
    if (!user.mfaSecretEncrypted) {
      throw new AppError(503, 'MFA_SECRET_MISSING', 'MFA is enabled but its encrypted TOTP secret is missing');
    }
    return {
      mfaRequired: true,
      challengeToken: jwt.sign(
        { sub: user.id, typ: 'mfa-challenge' },
        config.JWT_ACCESS_SECRET,
        { expiresIn: '5m', jwtid: randomUUID(), issuer: 'retail-pos-mfa' }
      )
    };
  }
  const session = await createSession(sessionUser, details);
  return authDto(userDto(sessionUser, roleCode), session.accessToken, session.refreshToken);
}

export async function getRolePermissions(roleCode) {
  const role = await roles.findActiveByCode(roleCode);
  return Array.isArray(role?.permissions) ? role.permissions : [];
}

export async function loginSso({ email }, details = {}) {
  const user = await users.findByEmail(String(email ?? '').trim().toLowerCase());
  if (!user || !user.active) throw new AppError(401, 'SSO_ACCOUNT_NOT_LINKED', 'Akun SSO tidak terhubung ke akun aktif di aplikasi');
  const roleCode = await getActiveRoleCode(user);
  if (!roleCode) throw new AppError(403, 'ROLE_INACTIVE', 'Role akun tidak aktif');
  if (user.mfaEnabled) {
    return { mfaRequired: true, challengeToken: jwt.sign(
      { sub: user.id, typ: 'mfa-challenge' }, config.JWT_ACCESS_SECRET,
      { expiresIn: '5m', jwtid: randomUUID(), issuer: 'retail-pos-mfa' }
    ) };
  }
  const sessionUser = userWithRole(user, roleCode);
  const session = await createSession(sessionUser, details);
  return authDto(userDto(sessionUser, roleCode), session.accessToken, session.refreshToken);
}

export async function completeMfaLogin({ challengeToken, code }, details = {}) {
  let challenge;
  try {
    challenge = jwt.verify(challengeToken, config.JWT_ACCESS_SECRET, { issuer: 'retail-pos-mfa' });
  } catch {
    throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'MFA challenge is invalid or expired');
  }
  if (challenge.typ !== 'mfa-challenge' || !challenge.sub || !challenge.jti) {
    throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'MFA challenge is invalid or expired');
  }
  const user = await users.findById(challenge.sub);
  if (!user || !user.active || !user.mfaEnabled || !user.mfaSecretEncrypted) {
    throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'MFA challenge is invalid or expired');
  }
  const roleCode = await getActiveRoleCode(user);
  if (!roleCode) throw new AppError(403, 'ROLE_INACTIVE', 'Your role is inactive');
  let counter = null;
  let recoveryCodeHash = null;
  if (/^\d{6}$/.test(code)) {
    const secret = decryptMfaSecret(user.mfaSecretEncrypted);
    counter = verifyTotpCode(
      secret,
      code,
      Date.now() / 1000,
      Number(user.mfaLastCounter ?? -1)
    );
    if (counter === null) {
      throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator code is invalid or already used');
    }
  } else {
    recoveryCodeHash = hashMfaRecoveryCode(code);
    if (!recoveryCodeHash) {
      throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator or recovery code is invalid or already used');
    }
  }
  const challengeUse = await redis.set(`mfa-challenge-used:${challenge.jti}`, '1', 'EX', 300, 'NX');
  if (challengeUse !== 'OK') {
    throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'MFA challenge is invalid or already used');
  }
  if (counter !== null) {
    if (!(await users.consumeMfaCounter(user.id, user.mfaLastCounter ?? null, counter))) {
      throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator code is invalid or already used');
    }
  } else if (!(await recoveryCodes.consume(user.id, recoveryCodeHash))) {
    throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator or recovery code is invalid or already used');
  }
  const sessionUser = userWithRole(user, roleCode);
  const session = await createSession(sessionUser, details);
  return authDto(userDto(sessionUser, roleCode), session.accessToken, session.refreshToken);
}

export async function getMfaStatus(userId) {
  const user = await users.findById(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User was not found');
  return {
    enabled: Boolean(user.mfaEnabled),
    recoveryCodesRemaining: user.mfaEnabled ? await recoveryCodes.countUnused(userId) : 0
  };
}

export async function startMfaEnrollment({ userId, password }) {
  const user = await users.findById(userId);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Password is incorrect');
  }
  if (user.mfaEnabled) throw new AppError(409, 'MFA_ALREADY_ENABLED', 'MFA is already enabled');
  const secret = generateTotpSecret();
  const encryptedSecret = encryptMfaSecret(secret);
  await redis.set(`mfa-enrollment:${userId}`, encryptedSecret, 'EX', 600);
  return {
    secret,
    otpauthUri: createTotpUri(secret, user.email),
    expiresIn: 600
  };
}

export async function confirmMfaEnrollment({ userId, currentSessionId, code }) {
  const encryptedSecret = await redis.get(`mfa-enrollment:${userId}`);
  if (!encryptedSecret) throw new AppError(410, 'MFA_ENROLLMENT_EXPIRED', 'MFA enrollment expired; start again');
  const secret = decryptMfaSecret(encryptedSecret);
  const counter = verifyTotpCode(secret, code);
  if (counter === null) throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator code is invalid');
  const generatedCodes = generateMfaRecoveryCodes();
  await transactions.run(async (transaction) => {
    const user = await users.findById(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user || user.mfaEnabled) {
      throw new AppError(409, 'MFA_STATE_CHANGED', 'MFA settings changed; reload account security');
    }
    const updated = await users.updateMfaState(userId, true, {
      mfaEnabled: true,
      mfaSecretEncrypted: encryptedSecret,
      mfaLastCounter: counter
    }, transaction);
    if (!updated) throw new AppError(409, 'MFA_STATE_CHANGED', 'MFA settings changed; reload account security');
    await recoveryCodes.replaceForUser(
      userId,
      generatedCodes.map(hashMfaRecoveryCode),
      transaction
    );
  });
  await redis.del(`mfa-enrollment:${userId}`);
  const sessionIds = await redis.smembers(`user-sessions:${userId}`);
  for (const sessionId of sessionIds) {
    if (sessionId !== currentSessionId) await revokeSession(sessionId);
  }
  return {
    enabled: true,
    recoveryCodesRemaining: generatedCodes.length,
    recoveryCodes: generatedCodes,
    reauthenticationRequired: true
  };
}

export async function regenerateMfaRecoveryCodes({ userId, password, code }) {
  const generatedCodes = generateMfaRecoveryCodes();
  await transactions.run(async (transaction) => {
    const user = await users.findById(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Password is incorrect');
    }
    if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
      throw new AppError(409, 'MFA_NOT_ENABLED', 'MFA is not enabled');
    }
    const secret = decryptMfaSecret(user.mfaSecretEncrypted);
    const counter = verifyTotpCode(
      secret,
      code,
      Date.now() / 1000,
      Number(user.mfaLastCounter ?? -1)
    );
    if (counter === null || !(await users.consumeMfaCounter(
      userId,
      user.mfaLastCounter ?? null,
      counter,
      transaction
    ))) {
      throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator code is invalid or already used');
    }
    await recoveryCodes.replaceForUser(
      userId,
      generatedCodes.map(hashMfaRecoveryCode),
      transaction
    );
  });
  return { recoveryCodes: generatedCodes, recoveryCodesRemaining: generatedCodes.length };
}

export async function disableMfa({ userId, password, code }) {
  await transactions.run(async (transaction) => {
    const user = await users.findById(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Password is incorrect');
    }
    if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
      throw new AppError(409, 'MFA_NOT_ENABLED', 'MFA is not enabled');
    }
    const secret = decryptMfaSecret(user.mfaSecretEncrypted);
    const counter = verifyTotpCode(secret, code, Date.now() / 1000, Number(user.mfaLastCounter ?? -1));
    if (counter === null || !(await users.consumeMfaCounter(
      user.id,
      user.mfaLastCounter ?? null,
      counter,
      transaction
    ))) {
      throw new AppError(401, 'MFA_CODE_INVALID', 'Authenticator code is invalid or already used');
    }
    const updated = await users.updateMfaState(userId, false, {
      mfaEnabled: false,
      mfaSecretEncrypted: null,
      mfaLastCounter: null
    }, transaction);
    if (!updated) throw new AppError(409, 'MFA_STATE_CHANGED', 'MFA settings changed; reload account security');
    await recoveryCodes.replaceForUser(userId, [], transaction);
  });
  const sessionIds = await redis.smembers(`user-sessions:${userId}`);
  for (const sessionId of sessionIds) await revokeSession(sessionId);
  return { enabled: false, reauthenticationRequired: true };
}

export async function listSessions(userId, currentSessionId) {
  const user = await users.findById(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User was not found');
  const authVersion = Number(user.authVersion ?? 0);
  const key = `user-sessions:${userId}`;
  const sessionIds = await redis.smembers(key);
  const sessions = await Promise.all(sessionIds.map(async (sessionId) => {
    const [ownerId, rawMetadata] = await Promise.all([
      redis.get(`session-user:${sessionId}`),
      redis.get(`session-meta:${sessionId}`)
    ]);
    if (ownerId !== userId) {
      await redis.srem(key, sessionId);
      return null;
    }
    if (!rawMetadata) {
      await revokeSession(sessionId);
      return null;
    }
    let metadata;
    try {
      metadata = JSON.parse(rawMetadata);
    } catch {
      throw new AppError(500, 'SESSION_METADATA_INVALID', 'Stored session metadata is invalid');
    }
    if (Number(metadata.authVersion ?? 0) !== authVersion) {
      await revokeSession(sessionId);
      return null;
    }
    return {
      id: sessionId,
      ...metadata,
      current: sessionId === currentSessionId
    };
  }));
  return sessions.filter(Boolean).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export async function revokeOwnSession({ userId, sessionId, currentSessionId }) {
  if (sessionId === currentSessionId) {
    throw new AppError(409, 'CURRENT_SESSION', 'Use logout to end the current session');
  }
  if (await redis.get(`session-user:${sessionId}`) !== userId) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'Session was not found');
  }
  await revokeSession(sessionId);
  return { revoked: true };
}

export async function refresh(refreshToken) {
  const sessionId = parseRefreshToken(refreshToken);
  const userId = await getSessionUserId(sessionId);
  if (!userId) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid or expired');
  const user = await users.findById(userId);
  if (!user || !user.active) {
    await revokeSession(sessionId);
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid or expired');
  }
  const rawMetadata = await redis.get(`session-meta:${sessionId}`);
  if (rawMetadata) {
    let metadata;
    try {
      metadata = JSON.parse(rawMetadata);
    } catch {
      throw new AppError(500, 'SESSION_METADATA_INVALID', 'Stored session metadata is invalid');
    }
    if (Number(metadata.authVersion ?? 0) !== Number(user.authVersion ?? 0)) {
      await revokeSession(sessionId);
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Account security changed; sign in again');
    }
  } else if (Number(user.authVersion ?? 0) !== 0) {
    await revokeSession(sessionId);
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Account security changed; sign in again');
  }

  const nextToken = createRefreshToken(sessionId);
  const currentDigest = refreshDigest(refreshToken);
  const nextDigest = refreshDigest(nextToken);
  const usedKey = `refresh-used:${sessionId}:${currentDigest}`;
  const result = await redis.eval(
    rotateScript,
    2,
    `refresh:${sessionId}`,
    usedKey,
    currentDigest,
    nextDigest,
    config.REFRESH_TOKEN_TTL_SECONDS
  );
  if (result === -1) {
    await revokeSession(sessionId);
    throw new AppError(401, 'REFRESH_TOKEN_REUSE', 'Refresh token reuse detected; session revoked');
  }
  if (result !== 1) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid or expired');
  await redis.expire(`session-user:${sessionId}`, config.REFRESH_TOKEN_TTL_SECONDS);
  const roleCode = await getActiveRoleCode(user);
  if (!roleCode) {
    await revokeSession(sessionId);
    throw new AppError(403, 'ROLE_INACTIVE', 'Your role is inactive');
  }
  const sessionUser = userWithRole(user, roleCode);
  const accessToken = await issueAccessToken(sessionUser, sessionId);
  if (!rawMetadata) {
    const metadata = {
      createdAt: new Date().toISOString(),
      userAgent: null,
      ipAddress: null,
      authVersion: Number(user.authVersion ?? 0)
    };
    const pipeline = redis.pipeline();
    pipeline.set(`session-meta:${sessionId}`, JSON.stringify(metadata), 'EX', config.REFRESH_TOKEN_TTL_SECONDS);
    pipeline.sadd(`user-sessions:${user.id}`, sessionId);
    pipeline.expire(`user-sessions:${user.id}`, config.REFRESH_TOKEN_TTL_SECONDS);
    await execPipeline(pipeline);
  }
  await redis.expire(`session-meta:${sessionId}`, config.REFRESH_TOKEN_TTL_SECONDS);
  await redis.expire(`user-sessions:${user.id}`, config.REFRESH_TOKEN_TTL_SECONDS);
  return authDto(userDto(sessionUser, roleCode), accessToken, nextToken);
}

async function getSessionUserId(sessionId) {
  return redis.get(`session-user:${sessionId}`);
}

export async function logout(sessionId) {
  if (sessionId) await revokeSession(sessionId);
}

export async function resetUserAccess({ actorId, userId, password, restoreAccount = false }) {
  if (actorId === userId) {
    throw new AppError(409, 'SELF_ACCESS_RESET_FORBIDDEN', 'Gunakan pengaturan keamanan untuk mereset akses akun sendiri');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const result = await transactions.run(async (transaction) => {
    const user = await users.findById(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User was not found');
    await records.update(user, {
      passwordHash,
      authVersion: Number(user.authVersion ?? 0) + 1,
      mfaEnabled: false,
      mfaSecretEncrypted: null,
      mfaLastCounter: null,
      ...(restoreAccount ? { active: true } : {})
    }, { transaction });
    await recoveryCodes.replaceForUser(user.id, [], transaction);
    return { active: restoreAccount ? true : user.active };
  });
  const sessionIds = await redis.smembers(`user-sessions:${userId}`);
  for (const sessionId of sessionIds) await revokeSession(sessionId);
  return { userId, ...result, sessionsRevoked: sessionIds.length };
}

export async function verifyAccessToken(token) {
  const payload = jwt.verify(token, config.JWT_ACCESS_SECRET, { issuer: 'retail-pos' });
  if (await redis.get(`access:${accessTokenDigest(token)}`) !== payload.sid) {
    throw new AppError(401, 'UNAUTHORIZED', 'Access token has been revoked');
  }
  const user = await users.findById(payload.sub);
  if (!user || !user.active || user.role !== payload.role) {
    throw new AppError(401, 'UNAUTHORIZED', 'User is inactive or no longer exists');
  }
  if (Number(payload.ver ?? 0) !== Number(user.authVersion ?? 0)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account security changed; sign in again');
  }
  const roleCode = await getActiveRoleCode(user);
  if (!roleCode) throw new AppError(403, 'ROLE_INACTIVE', 'User role is inactive');
  if (roleCode !== payload.role) {
    throw new AppError(401, 'UNAUTHORIZED', 'User role changed; login again');
  }
  return { id: user.id, name: user.name, role: roleCode, sessionId: payload.sid };
}
