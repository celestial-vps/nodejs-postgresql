import { randomUUID } from 'node:crypto';
import { listUserBranchIds } from './branch-access-service.js';
import { AppError } from '../utils/errors.js';
import { PosMerchandisingRepository } from '../repositories/pos-merchandising-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const readinessKeys = ['images', 'barcode', 'pricing', 'shelf', 'training', 'compliance', 'inventory'];

export function createPosMerchandisingService({ db, getUserBranchIds = listUserBranchIds } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new PosMerchandisingRepository(db);
  const normalizeId = (id) => String(id).toLowerCase();

  async function assertBranchAccess(user, branchId, transaction) {
    const [branch] = await sqlRepository.assertBranchAccess({ branchId }, transaction);
    if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    const branchIds = await getUserBranchIds(user);
    if (branchIds !== null && !branchIds.some((id) => normalizeId(id) === normalizeId(branchId))) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function assertProduct(productId, transaction) {
    const [product] = await sqlRepository.assertProduct({ productId }, transaction);
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk aktif tidak ditemukan');
  }

  async function assertProducts(productIds, transaction) {
    const uniqueIds = [...new Set(productIds)];
    if (!uniqueIds.length) return;
    const rows = await sqlRepository.assertProducts({ productIds: uniqueIds }, transaction);
    const found = new Set(rows.map((row) => normalizeId(row.id)));
    if (uniqueIds.some((id) => !found.has(normalizeId(id)))) {
      throw new AppError(400, 'INVALID_PRODUCT', 'Satu atau beberapa produk tidak ditemukan atau tidak aktif');
    }
  }

  async function lockBranchProduct(transaction, branchId, productId) {
    await sqlRepository.lockBranchProduct({ branchId, productId }, transaction);
  }

  async function getLayout(layoutId, user, transaction) {
    const [layout] = await sqlRepository.getLayout({ layoutId }, transaction);
    if (!layout) throw new AppError(404, 'SHELF_LAYOUT_NOT_FOUND', 'Layout rak tidak ditemukan');
    await assertBranchAccess(user, layout.branchId, transaction);
    return layout;
  }

  return {
    async listBranchProducts(user, branchId, search = '') {
      await assertBranchAccess(user, branchId);
      return sqlRepository.listBranchProducts({ branchId, search, pattern: `%${search}%` });
    },

    async setProductStatus(branchId, productId, input, actor) {
      return transactionManager.run(async (transaction) => {
        await assertBranchAccess(actor, branchId, transaction);
        await assertProduct(productId, transaction);
        await lockBranchProduct(transaction, branchId, productId);
        const [product] = await sqlRepository.setProductStatus({ productId }, transaction);
        const [policy] = await sqlRepository.setProductStatusPosMarkdownPolicies({ branchId }, transaction);
        if (input.status === 'clearance') {
          const markdownPrice = Number(input.markdownPrice);
          const regularPrice = Number(product.salePrice);
          const discountPercent = ((regularPrice - markdownPrice) / regularPrice) * 100;
          const marginPercent = regularPrice > 0
            ? ((markdownPrice - Number(product.costPrice ?? 0)) / markdownPrice) * 100
            : 0;
          if (markdownPrice >= regularPrice || discountPercent > Number(policy?.maxMarkdownPercent ?? 30)) {
            throw new AppError(409, 'MARKDOWN_POLICY_VIOLATION', 'Harga clearance melampaui batas markdown cabang');
          }
          if (marginPercent < Number(policy?.minimumMarginPercent ?? 0)) {
            throw new AppError(409, 'MARKDOWN_MARGIN_VIOLATION', 'Harga clearance di bawah margin minimum cabang');
          }
        }
        const [current] = await sqlRepository.discountPercentPosBranchProductStatus({ branchId, productId }, transaction);
        const markdownPrice = input.status === 'clearance' ? input.markdownPrice : null;
        await sqlRepository.discountPercentInsertPosBranchProductStatus({ branchId, productId, status: input.status, markdownPrice, note: input.reason, actorId: actor.id }, transaction);
        await sqlRepository.discountPercentInsertPosBranchProductStatusHistory({
              id: randomUUID(), branchId, productId, previousStatus: current?.status ?? null,
              newStatus: input.status, markdownPrice, reason: input.reason, actorId: actor.id
            }, transaction);
        return { branchId, productId, status: input.status, markdownPrice, note: input.reason };
      });
    },

    async listStatusHistory(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      await assertProduct(productId);
      return sqlRepository.listStatusHistory({ branchId, productId });
    },

    async listQualityHolds(user, branchId) {
      await assertBranchAccess(user, branchId);
      return sqlRepository.listQualityHolds({ branchId });
    },

    async createQualityHold(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      if (input.warehouseId) {
        const [warehouse] = await sqlRepository.statementInventoryWarehouses({ warehouseId: input.warehouseId, branchId: input.branchId });
        if (!warehouse) throw new AppError(400, 'INVALID_HOLD_WAREHOUSE', 'Gudang harus aktif dan berada di cabang yang sama');
      }
      const [hold] = await sqlRepository.statementInsertPosQualityHolds({ id: randomUUID(), ...input, expiresAt: input.expiresAt ?? null, actorId: actor.id });
      return hold;
    },

    async decideQualityHold(holdId, input, actor) {
      return transactionManager.run(async (transaction) => {
        const [current] = await sqlRepository.decideQualityHold({ holdId }, transaction);
        if (!current) throw new AppError(404, 'QUALITY_HOLD_NOT_FOUND', 'Quality hold tidak ditemukan');
        await assertBranchAccess(actor, current.branchId, transaction);
        await lockBranchProduct(transaction, current.branchId, current.productId);
        if ((input.status === 'approved' || input.status === 'rejected') && current.status !== 'pending') {
          throw new AppError(409, 'QUALITY_HOLD_ALREADY_DECIDED', 'Quality hold ini sudah diputuskan');
        }
        if (input.status === 'cleared' && current.status !== 'approved') {
          throw new AppError(409, 'QUALITY_HOLD_NOT_ACTIVE', 'Hanya hold yang disetujui yang dapat dibersihkan');
        }
        const [hold] = await sqlRepository.statementUpdatePosQualityHolds({ holdId, ...input, actorId: actor.id }, transaction);
        return hold;
      });
    },

    async listDisplayStock(user, branchId) {
      await assertBranchAccess(user, branchId);
      return sqlRepository.listDisplayStock({ branchId });
    },

    async setDisplayStock(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      const stockType = input.stockType ?? 'display';
      const [stock] = await sqlRepository.setDisplayStock({ ...input, stockType, actorId: actor.id });
      return stock;
    },

    async getMarkdownPolicy(user, branchId) {
      await assertBranchAccess(user, branchId);
      const [policy] = await sqlRepository.getMarkdownPolicy({ branchId });
      return policy ?? {
        branchId, maxMarkdownPercent: '30.00', minimumMarginPercent: '0.00',
        approvalThresholdPercent: '0.00', updatedAt: null
      };
    },

    async setMarkdownPolicy(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      const [policy] = await sqlRepository.setMarkdownPolicy({ ...input, actorId: actor.id });
      return policy;
    },

    async listSubstitutes(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      if (productId) await assertProduct(productId);
      return sqlRepository.listSubstitutes({ branchId, productId: productId ?? null });
    },

    async createSubstitute(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProducts([input.productId, input.substituteProductId]);
      if (normalizeId(input.productId) === normalizeId(input.substituteProductId)) {
        throw new AppError(400, 'INVALID_SUBSTITUTE', 'Produk pengganti harus berbeda dari produk asal');
      }
      const [substitute] = await sqlRepository.createSubstitute({ ...input, id: randomUUID(), actorId: actor.id });
      return substitute;
    },

    async deactivateSubstitute(substituteId, actor) {
      const [current] = await sqlRepository.deactivateSubstitutePosProductSubstitutes({ substituteId });
      if (!current) throw new AppError(404, 'SUBSTITUTE_NOT_FOUND', 'Substitusi tidak ditemukan');
      await assertBranchAccess(actor, current.branchId);
      const [substitute] = await sqlRepository.deactivateSubstituteUpdatePosProductSubstitutes({ substituteId });
      return substitute;
    },

    async listShelfLayouts(user, branchId) {
      await assertBranchAccess(user, branchId);
      return sqlRepository.listShelfLayouts({ branchId });
    },

    async saveShelfLayout(input, actor, layoutId = null) {
      await assertBranchAccess(actor, input.branchId);
      await assertProducts(input.placements.map((item) => item.productId));
      if (layoutId) {
        const current = await getLayout(layoutId, actor);
        if (normalizeId(current.branchId) !== normalizeId(input.branchId)) {
          throw new AppError(400, 'SHELF_BRANCH_MISMATCH', 'Cabang layout tidak dapat diubah');
        }
      }
      const [layout] = await sqlRepository.statementInsertPosShelfLayouts({
            id: layoutId ?? randomUUID(), ...input,
            placements: JSON.stringify(input.placements), actorId: actor.id
          });
      return layout;
    },

    async listShelfInspections(layoutId, user) {
      await getLayout(layoutId, user);
      return sqlRepository.listShelfInspections({ layoutId });
    },

    async createShelfInspection(layoutId, input, actor) {
      await getLayout(layoutId, actor);
      const [inspection] = await sqlRepository.createShelfInspection({
            id: randomUUID(), layoutId, checklist: JSON.stringify(input.checklist),
            notes: input.notes ?? null, actorId: actor.id
          });
      return inspection;
    },

    async getReadiness(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      await assertProduct(productId);
      const [readiness] = await sqlRepository.getReadiness({ branchId, productId });
      return {
        branchId, productId,
        checklist: readiness?.checklist ?? Object.fromEntries(readinessKeys.map((key) => [key, false])),
        updatedAt: readiness?.updatedAt ?? null
      };
    },

    async setReadiness(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      const [readiness] = await sqlRepository.setReadiness({
            ...input,
            checklist: JSON.stringify(Object.fromEntries(readinessKeys.map((key) => [key, input.checklist[key] === true]))),
            actorId: actor.id
          });
      return readiness;
    },

    async previewCatalog(user, branchId, search = '') {
      await assertBranchAccess(user, branchId);
      return sqlRepository.previewCatalog({ branchId, search, pattern: `%${search}%` });
    },

    async recordBlockedCheckoutAttempts(events) {
      if (!events.length) return;
      await transactionManager.run(async (transaction) => {
        for (const event of events) {
          await sqlRepository.statementInsertPosBlockedCheckoutEvents({ id: randomUUID(), ...event }, transaction);
        }
      });
    },

    async listBlockedCheckoutEvents(user, { branchId, from, to, page = 1, limit = 100 }) {
      const branchIds = await getUserBranchIds(user);
      if (branchId) await assertBranchAccess(user, branchId);
      if (branchIds !== null && !branchIds.length) return [];

      return sqlRepository.statement({
        branchId: branchId || null, branchIds, from: from || null, to: to || null, limit, offset: (page - 1) * limit
      });
    },

    async assertCheckoutProducts(productIds, warehouseId, transaction, quantityByProduct = new Map()) {
      const quantities = new Map([...quantityByProduct].map(([id, quantity]) => [normalizeId(id), quantity]));
      const [warehouse] = await sqlRepository.assertCheckoutProducts({ warehouseId: warehouseId ?? null }, transaction);
      if (!warehouse) return new Map();
      const orderedIds = [...productIds].sort((a, b) => normalizeId(a).localeCompare(normalizeId(b)));
      for (const productId of orderedIds) {
        await lockBranchProduct(transaction, warehouse.branchId, productId);
      }
      const rows = await sqlRepository.statementPosQualityHolds({ branchId: warehouse.branchId, productIds }, transaction);
      const statuses = new Map(rows.map((row) => [normalizeId(row.productId), row]));
      const blockedItems = [];
      for (const productId of productIds) {
        const row = statuses.get(normalizeId(productId));
        if (!row) continue;
        const reason = row.qualityHeld
          ? 'quality_hold'
          : row.status === 'hold'
            ? 'branch_hold'
            : row.status === 'discontinued'
              ? 'branch_discontinued'
              : null;
        if (reason) blockedItems.push({
          branchId: warehouse.branchId,
          productId: row.productId,
          quantity: Number(quantities.get(normalizeId(row.productId)) ?? 1),
          reason,
          sku: row.sku
        });
      }
      if (blockedItems.length) {
        const error = new AppError(
          409, 'PRODUCT_NOT_SELLABLE',
          `Produk ${blockedItems[0].sku} tidak dapat dijual di cabang ini`
        );
        error.posBlockedCheckoutItems = blockedItems;
        throw error;
      }
      return statuses;
    }
  };
}

export const posMerchandisingService = createPosMerchandisingService();
