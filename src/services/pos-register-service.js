import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { listUserBranchIds } from './branch-access-service.js';
import { AppError } from '../utils/errors.js';

export function createPosRegisterService({ db = sequelize, getUserBranchIds = listUserBranchIds } = {}) {
  const normalizeId = (id) => String(id).toLowerCase();

  async function assertBranchAccess(user, branchId) {
    const branchIds = await getUserBranchIds(user);
    if (branchIds !== null && !branchIds.some((id) => normalizeId(id) === normalizeId(branchId))) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang register ini');
    }
  }

  async function getRegister(user, registerId, { requireActive = true, requireBranchActive = true } = {}) {
    const [register] = await db.query(
      `SELECT r.id, r.branch_id AS "branchId", r.code, r.name, r.metadata, r.active,
              b.active AS "branchActive"
       FROM pos_registers r JOIN store_branches b ON b.id = r.branch_id
       WHERE r.id = :registerId`,
      { replacements: { registerId }, type: QueryTypes.SELECT }
    );
    if (!register || (requireBranchActive && !register.branchActive) || (requireActive && !register.active)) {
      throw new AppError(404, 'POS_REGISTER_NOT_FOUND', 'Register aktif tidak ditemukan');
    }
    await assertBranchAccess(user, register.branchId);
    return register;
  }

  async function assertBranchExists(user, branchId) {
    const [branch] = await db.query(
      'SELECT id, active FROM store_branches WHERE id = :branchId',
      { replacements: { branchId }, type: QueryTypes.SELECT }
    );
    if (!branch?.active) throw new AppError(400, 'INVALID_BRANCH', 'Cabang aktif tidak ditemukan');
    await assertBranchAccess(user, branch.id);
  }

  async function assertReferencesExist(table, ids, errorCode, label) {
    if (!ids.length) return;
    const rows = await db.query(
      `SELECT id FROM ${table} WHERE id IN (:ids) AND active = true`,
      { replacements: { ids }, type: QueryTypes.SELECT }
    );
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
      return db.query(
        `SELECT r.id, r.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
                r.code, r.name, r.metadata, r.active, r.created_at AS "createdAt",
                r.updated_at AS "updatedAt"
         FROM pos_registers r JOIN store_branches b ON b.id = r.branch_id
         WHERE (CAST(:isAdmin AS boolean) OR (r.active = true AND b.active = true))
           ${scope}
         ORDER BY b.code, r.code`,
        {
          replacements: { isAdmin: user.role === 'admin', branchIds: branchIds ?? [] },
          type: QueryTypes.SELECT
        }
      );
    },

    async createRegister(input, actor) {
      await assertBranchExists(actor, input.branchId);
      const [register] = await db.query(
        `INSERT INTO pos_registers (id, branch_id, code, name, metadata, created_by, updated_by)
         VALUES (:id, :branchId, :code, :name, CAST(:metadata AS jsonb), :actorId, :actorId)
         RETURNING id, branch_id AS "branchId", code, name, metadata, active,
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        {
          replacements: {
            id: randomUUID(), ...input, metadata: JSON.stringify(input.metadata ?? {}), actorId: actor.id
          },
          type: QueryTypes.SELECT
        }
      );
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
      const [register] = await db.query(
        `UPDATE pos_registers SET branch_id = :branchId, code = :code, name = :name,
           metadata = CAST(:metadata AS jsonb), updated_by = :actorId, updated_at = now()
         WHERE id = :registerId
         RETURNING id, branch_id AS "branchId", code, name, metadata, active,
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        { replacements: values, type: QueryTypes.SELECT }
      );
      return register;
    },

    async deactivateRegister(registerId, actor) {
      await getRegister(actor, registerId, { requireActive: false, requireBranchActive: false });
      const [register] = await db.query(
        `UPDATE pos_registers SET active = false, updated_by = :actorId, updated_at = now()
         WHERE id = :registerId
         RETURNING id, branch_id AS "branchId", code, name, metadata, active,
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        { replacements: { registerId, actorId: actor.id }, type: QueryTypes.SELECT }
      );
      return register;
    },

    async getPreferences(registerId, user) {
      await getRegister(user, registerId);
      const [row] = await db.query(
        `SELECT preferences, updated_at AS "updatedAt"
         FROM pos_register_user_preferences WHERE register_id = :registerId AND user_id = :userId`,
        { replacements: { registerId, userId: user.id }, type: QueryTypes.SELECT }
      );
      return { registerId, preferences: row?.preferences ?? {}, updatedAt: row?.updatedAt ?? null };
    },

    async updatePreferences(registerId, preferences, user) {
      await getRegister(user, registerId);
      const [row] = await db.query(
        `INSERT INTO pos_register_user_preferences (register_id, user_id, preferences)
         VALUES (:registerId, :userId, CAST(:preferences AS jsonb))
         ON CONFLICT (register_id, user_id) DO UPDATE SET
           preferences = EXCLUDED.preferences, updated_at = now()
         RETURNING preferences, updated_at AS "updatedAt"`,
        {
          replacements: { registerId, userId: user.id, preferences: JSON.stringify(preferences) },
          type: QueryTypes.SELECT
        }
      );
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
      await db.query(`UPDATE pos_registers SET metadata=CAST(:metadata AS jsonb),updated_by=:actorId,updated_at=now() WHERE id=:registerId`, {
        replacements: { registerId, actorId: actor.id, metadata: JSON.stringify(metadata) }
      });
      return { registerId, peripherals: normalized };
    },

    async peripheralHeartbeat(registerId, deviceId, status, actor) {
      const register = await getRegister(actor, registerId);
      const peripherals = Array.isArray(register.metadata?.peripherals) ? register.metadata.peripherals : [];
      const index = peripherals.findIndex((item) => item.deviceId === deviceId);
      if (index < 0) throw new AppError(404, 'POS_PERIPHERAL_NOT_FOUND', 'Periferal tidak terdaftar pada register ini');
      peripherals[index] = { ...peripherals[index], status, lastSeenAt: new Date().toISOString() };
      const metadata = { ...(register.metadata ?? {}), peripherals };
      await db.query(`UPDATE pos_registers SET metadata=CAST(:metadata AS jsonb),updated_at=now() WHERE id=:registerId`, {
        replacements: { registerId, metadata: JSON.stringify(metadata) }
      });
      return { registerId, deviceId, status, lastSeenAt: peripherals[index].lastSeenAt };
    },

    async getFavorites(registerId, user) {
      await getRegister(user, registerId);
      const [products, categories] = await Promise.all([
        db.query(
          `SELECT product_id AS id FROM pos_register_favorite_products
           WHERE register_id = :registerId AND user_id = :userId ORDER BY created_at, product_id`,
          { replacements: { registerId, userId: user.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT category_id AS id FROM pos_register_favorite_categories
           WHERE register_id = :registerId AND user_id = :userId ORDER BY created_at, category_id`,
          { replacements: { registerId, userId: user.id }, type: QueryTypes.SELECT }
        )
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
      await db.transaction(async (transaction) => {
        await db.query(
          'DELETE FROM pos_register_favorite_products WHERE register_id = :registerId AND user_id = :userId',
          { replacements: { registerId, userId: user.id }, transaction }
        );
        await db.query(
          'DELETE FROM pos_register_favorite_categories WHERE register_id = :registerId AND user_id = :userId',
          { replacements: { registerId, userId: user.id }, transaction }
        );
        for (const productId of productIds) {
          await db.query(
            `INSERT INTO pos_register_favorite_products (register_id, user_id, product_id)
             VALUES (:registerId, :userId, :favoriteId)`,
            { replacements: { registerId, userId: user.id, favoriteId: productId }, transaction }
          );
        }
        for (const categoryId of categoryIds) {
          await db.query(
            `INSERT INTO pos_register_favorite_categories (register_id, user_id, category_id)
             VALUES (:registerId, :userId, :favoriteId)`,
            { replacements: { registerId, userId: user.id, favoriteId: categoryId }, transaction }
          );
        }
      });
      return { registerId, productIds, categoryIds };
    }
  };
}

export const posRegisterService = createPosRegisterService();
