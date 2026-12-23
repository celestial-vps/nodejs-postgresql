import { randomUUID } from 'node:crypto';
import { listUserBranchIds } from './branch-access-service.js';
import { AppError } from '../utils/errors.js';
import { PosRegisterRepository } from '../repositories/pos-register-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createPosRegisterService({ db, getUserBranchIds = listUserBranchIds } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PosRegisterRepository(db);
  const normalizeId = (id) => String(id).toLowerCase();

  async function assertBranchAccess(user, branchId) {
    const branchIds = await getUserBranchIds(user);
    if (branchIds !== null && !branchIds.some((id) => normalizeId(id) === normalizeId(branchId))) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang register ini');
    }
  }

  async function getRegister(user, registerId, { requireActive = true, requireBranchActive = true } = {}) {
    const [register] = await sqlRepository.getRegister({ registerId });
    if (!register || (requireBranchActive && !register.branchActive) || (requireActive && !register.active)) {
      throw new AppError(404, 'POS_REGISTER_NOT_FOUND', 'Register aktif tidak ditemukan');
    }
    await assertBranchAccess(user, register.branchId);
    return register;
  }

  async function assertBranchExists(user, branchId) {
    const [branch] = await sqlRepository.assertBranchExists({ branchId });
    if (!branch?.active) throw new AppError(400, 'INVALID_BRANCH', 'Cabang aktif tidak ditemukan');
    await assertBranchAccess(user, branch.id);
  }

  async function assertReferencesExist(table, ids, errorCode, label) {
    if (!ids.length) return;
    const rows = await sqlRepository.assertReferencesExist([table], { ids });
    const found = new Set(rows.map((row) => normalizeId(row.id)));
    if (ids.some((id) => !found.has(normalizeId(id)))) {
      throw new AppError(400, errorCode, `Satu atau beberapa ${label} tidak ditemukan atau tidak aktif`);
    }
  }

  return {
    async listRegisters(user) {
      const branchIds = await getUserBranchIds(user);
      if (user.role !== 'admin' && !branchIds.length) return [];
      const scope = branchIds === null ? '' : 'AND r.branch_id IN (:branchIds)';
      return sqlRepository.listRegisters([scope], { isAdmin: user.role === 'admin', branchIds: branchIds ?? [] });
    },

    async createRegister(input, actor) {
      await assertBranchExists(actor, input.branchId);
      const [register] = await sqlRepository.createRegister({
            id: randomUUID(), ...input, metadata: JSON.stringify(input.metadata ?? {}), actorId: actor.id
          });
      return register;
    },

    async updateRegister(registerId, input, actor) {
      const current = await getRegister(actor, registerId, { requireActive: false, requireBranchActive: false });
      if (input.branchId) await assertBranchExists(actor, input.branchId);
      const values = {
        registerId,
        branchId: input.branchId ?? current.branchId,
        code: input.code ?? current.code,
        name: input.name ?? current.name,
        metadata: JSON.stringify(input.metadata ?? current.metadata),
        actorId: actor.id
      };
      const [register] = await sqlRepository.updateRegister(values);
      return register;
    },

    async deactivateRegister(registerId, actor) {
      await getRegister(actor, registerId, { requireActive: false, requireBranchActive: false });
      const [register] = await sqlRepository.deactivateRegister({ registerId, actorId: actor.id });
      return register;
    },

    async getPreferences(registerId, user) {
      await getRegister(user, registerId);
      const [row] = await sqlRepository.getPreferences({ registerId, userId: user.id });
      return { registerId, preferences: row?.preferences ?? {}, updatedAt: row?.updatedAt ?? null };
    },

    async updatePreferences(registerId, preferences, user) {
      await getRegister(user, registerId);
      const [row] = await sqlRepository.updatePreferences({ registerId, userId: user.id, preferences: JSON.stringify(preferences) });
      return { registerId, preferences: row.preferences, updatedAt: row.updatedAt };
    },

    async getPeripherals(registerId, user) {
      const register = await getRegister(user, registerId);
      return { registerId, peripherals: register.metadata?.peripherals ?? [] };
    },

    async updatePeripherals(registerId, peripherals, actor) {
      const register = await getRegister(actor, registerId, { requireActive: false });
      const previous = Array.isArray(register.metadata?.peripherals) ? register.metadata.peripherals : [];
      const priorById = new Map(previous.map((item) => [item.deviceId, item]));
      const normalized = peripherals.map((item) => ({ ...item, status: priorById.get(item.deviceId)?.status ?? 'unknown', lastSeenAt: priorById.get(item.deviceId)?.lastSeenAt ?? null }));
      const metadata = { ...(register.metadata ?? {}), peripherals: normalized };
      await sqlRepository.updatePeripherals({ registerId, actorId: actor.id, metadata: JSON.stringify(metadata) });
      return { registerId, peripherals: normalized };
    },

    async peripheralHeartbeat(registerId, deviceId, status, actor) {
      const register = await getRegister(actor, registerId);
      const peripherals = Array.isArray(register.metadata?.peripherals) ? register.metadata.peripherals : [];
      const index = peripherals.findIndex((item) => item.deviceId === deviceId);
      if (index < 0) throw new AppError(404, 'POS_PERIPHERAL_NOT_FOUND', 'Periferal tidak terdaftar pada register ini');
      peripherals[index] = { ...peripherals[index], status, lastSeenAt: new Date().toISOString() };
      const metadata = { ...(register.metadata ?? {}), peripherals };
      await sqlRepository.peripheralHeartbeat({ registerId, metadata: JSON.stringify(metadata) });
      return { registerId, deviceId, status, lastSeenAt: peripherals[index].lastSeenAt };
    },

    async getFavorites(registerId, user) {
      await getRegister(user, registerId);
      const [products, categories] = await Promise.all([
        sqlRepository.getFavoritesPosRegisterFavoriteProducts({ registerId, userId: user.id }),
        sqlRepository.getFavoritesPosRegisterFavoriteCategories({ registerId, userId: user.id })
      ]);
      return {
        registerId,
        productIds: products.map((row) => row.id),
        categoryIds: categories.map((row) => row.id)
      };
    },

    async updateFavorites(registerId, { productIds, categoryIds }, user) {
      await getRegister(user, registerId);
      await assertReferencesExist('products', productIds, 'INVALID_FAVORITE_PRODUCTS', 'produk');
      await assertReferencesExist('product_categories', categoryIds, 'INVALID_FAVORITE_CATEGORIES', 'kategori');
      await transactionManager.run(async (transaction) => {
        await sqlRepository.updateFavoritesDeletePosRegisterFavoriteProducts({ registerId, userId: user.id }, transaction);
        await sqlRepository.updateFavoritesDeletePosRegisterFavoriteCategories({ registerId, userId: user.id }, transaction);
        for (const productId of productIds) {
          await sqlRepository.statementInsertPosRegisterFavoriteProducts({ registerId, userId: user.id, favoriteId: productId }, transaction);
        }
        for (const categoryId of categoryIds) {
          await sqlRepository.statementInsertPosRegisterFavoriteCategories({ registerId, userId: user.id, favoriteId: categoryId }, transaction);
        }
      });
      return { registerId, productIds, categoryIds };
    }
  };
}

export const posRegisterService = createPosRegisterService();
