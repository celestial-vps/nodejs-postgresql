import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { listUserBranchIds } from './branch-access-service.js';
import { AppError } from '../utils/errors.js';

const readinessKeys = ['images', 'barcode', 'pricing', 'shelf', 'training', 'compliance', 'inventory'];

export function createPosMerchandisingService({ db = sequelize, getUserBranchIds = listUserBranchIds } = {}) {
  const normalizeId = (id) => String(id).toLowerCase();

  async function assertBranchAccess(user, branchId, transaction) {
    const [branch] = await db.query(
      'SELECT id FROM store_branches WHERE id = :branchId AND active = true',
      { replacements: { branchId }, type: QueryTypes.SELECT, transaction }
    );
    if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    const branchIds = await getUserBranchIds(user);
    if (branchIds !== null && !branchIds.some((id) => normalizeId(id) === normalizeId(branchId))) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
  }

  async function assertProduct(productId, transaction) {
    const [product] = await db.query(
      'SELECT id FROM products WHERE id = :productId AND active = true',
      { replacements: { productId }, type: QueryTypes.SELECT, transaction }
    );
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk aktif tidak ditemukan');
  }

  async function assertProducts(productIds, transaction) {
    const uniqueIds = [...new Set(productIds)];
    if (!uniqueIds.length) return;
    const rows = await db.query(
      'SELECT id FROM products WHERE id IN (:productIds) AND active = true',
      { replacements: { productIds: uniqueIds }, type: QueryTypes.SELECT, transaction }
    );
    const found = new Set(rows.map((row) => normalizeId(row.id)));
    if (uniqueIds.some((id) => !found.has(normalizeId(id)))) {
      throw new AppError(400, 'INVALID_PRODUCT', 'Satu atau beberapa produk tidak ditemukan atau tidak aktif');
    }
  }

  async function lockBranchProduct(transaction, branchId, productId) {
    await db.query(
      'SELECT pg_advisory_xact_lock(hashtext(:branchId), hashtext(:productId))',
      { replacements: { branchId, productId }, transaction }
    );
  }

  async function getLayout(layoutId, user, transaction) {
    const [layout] = await db.query(
      `SELECT id, branch_id AS "branchId", name, zone, placements
       FROM pos_shelf_layouts WHERE id = :layoutId`,
      { replacements: { layoutId }, type: QueryTypes.SELECT, transaction }
    );
    if (!layout) throw new AppError(404, 'SHELF_LAYOUT_NOT_FOUND', 'Layout rak tidak ditemukan');
    await assertBranchAccess(user, layout.branchId, transaction);
    return layout;
  }

  return {
    async listBranchProducts(user, branchId, search = '') {
      await assertBranchAccess(user, branchId);
      return db.query(
        `SELECT p.id AS "productId", p.sku, p.name, p.sale_price AS "salePrice",
                COALESCE(s.status, 'sellable') AS status, s.markdown_price AS "markdownPrice",
                s.note, s.updated_at AS "updatedAt", d.quantity AS "displayQuantity",
                COALESCE(r.checklist, '{}'::jsonb) AS readiness
         FROM products p
         LEFT JOIN pos_branch_product_status s ON s.product_id = p.id AND s.branch_id = :branchId
         LEFT JOIN pos_display_stock d ON d.product_id = p.id AND d.branch_id = :branchId AND d.stock_type = 'display'
         LEFT JOIN pos_product_readiness r ON r.product_id = p.id AND r.branch_id = :branchId
         WHERE p.active = true AND (:search = '' OR p.name ILIKE :pattern OR p.sku ILIKE :pattern)
         ORDER BY p.name, p.sku LIMIT 250`,
        {
          replacements: { branchId, search, pattern: `%${search}%` },
          type: QueryTypes.SELECT
        }
      );
    },

    async setProductStatus(branchId, productId, input, actor) {
      return db.transaction(async (transaction) => {
        await assertBranchAccess(actor, branchId, transaction);
        await assertProduct(productId, transaction);
        await lockBranchProduct(transaction, branchId, productId);
        const [product] = await db.query(
          'SELECT sale_price AS "salePrice", cost_price AS "costPrice" FROM products WHERE id = :productId',
          { replacements: { productId }, type: QueryTypes.SELECT, transaction }
        );
        const [policy] = await db.query(
          `SELECT max_markdown_percent AS "maxMarkdownPercent",
                  minimum_margin_percent AS "minimumMarginPercent"
           FROM pos_markdown_policies WHERE branch_id = :branchId`,
          { replacements: { branchId }, type: QueryTypes.SELECT, transaction }
        );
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
        const [current] = await db.query(
          `SELECT status, markdown_price AS "markdownPrice"
           FROM pos_branch_product_status WHERE branch_id = :branchId AND product_id = :productId
           FOR UPDATE`,
          { replacements: { branchId, productId }, type: QueryTypes.SELECT, transaction }
        );
        const markdownPrice = input.status === 'clearance' ? input.markdownPrice : null;
        await db.query(
          `INSERT INTO pos_branch_product_status
             (branch_id, product_id, status, markdown_price, note, updated_by, updated_at)
           VALUES (:branchId, :productId, :status, :markdownPrice, :note, :actorId, now())
           ON CONFLICT (branch_id, product_id) DO UPDATE SET
             status = EXCLUDED.status, markdown_price = EXCLUDED.markdown_price,
             note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          { replacements: { branchId, productId, status: input.status, markdownPrice, note: input.reason, actorId: actor.id }, transaction }
        );
        await db.query(
          `INSERT INTO pos_branch_product_status_history
             (id, branch_id, product_id, previous_status, new_status, markdown_price, reason, changed_by)
           VALUES (:id, :branchId, :productId, :previousStatus, :newStatus, :markdownPrice, :reason, :actorId)`,
          {
            replacements: {
              id: randomUUID(), branchId, productId, previousStatus: current?.status ?? null,
              newStatus: input.status, markdownPrice, reason: input.reason, actorId: actor.id
            },
            transaction
          }
        );
        return { branchId, productId, status: input.status, markdownPrice, note: input.reason };
      });
    },

    async listStatusHistory(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      await assertProduct(productId);
      return db.query(
        `SELECT id, previous_status AS "previousStatus", new_status AS "newStatus",
                markdown_price AS "markdownPrice", reason, changed_by AS "changedBy",
                changed_at AS "changedAt"
         FROM pos_branch_product_status_history
         WHERE branch_id = :branchId AND product_id = :productId
         ORDER BY changed_at DESC LIMIT 100`,
        { replacements: { branchId, productId }, type: QueryTypes.SELECT }
      );
    },

    async listQualityHolds(user, branchId) {
      await assertBranchAccess(user, branchId);
      return db.query(
        `SELECT h.id, h.branch_id AS "branchId", h.product_id AS "productId",
                p.sku, p.name AS "productName", h.warehouse_id AS "warehouseId",
                h.item_condition AS "itemCondition", h.quantity, h.reason, h.status,
                h.expires_at AS "expiresAt", h.requested_by AS "requestedBy",
                h.decided_by AS "decidedBy", h.decision_note AS "decisionNote",
                h.created_at AS "createdAt"
         FROM pos_quality_holds h JOIN products p ON p.id = h.product_id
         WHERE h.branch_id = :branchId
         ORDER BY CASE h.status WHEN 'pending' THEN 0 ELSE 1 END, h.created_at DESC
         LIMIT 200`,
        { replacements: { branchId }, type: QueryTypes.SELECT }
      );
    },

    async createQualityHold(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      if (input.warehouseId) {
        const [warehouse] = await db.query(
          `SELECT id FROM inventory_warehouses
           WHERE id = :warehouseId AND branch_id = :branchId AND active = true`,
          { replacements: { warehouseId: input.warehouseId, branchId: input.branchId }, type: QueryTypes.SELECT }
        );
        if (!warehouse) throw new AppError(400, 'INVALID_HOLD_WAREHOUSE', 'Gudang harus aktif dan berada di cabang yang sama');
      }
      const [hold] = await db.query(
        `INSERT INTO pos_quality_holds
           (id, branch_id, product_id, warehouse_id, item_condition, quantity, reason, expires_at, requested_by)
         VALUES (:id, :branchId, :productId, :warehouseId, :itemCondition, :quantity, :reason, :expiresAt, :actorId)
         RETURNING id, branch_id AS "branchId", product_id AS "productId", warehouse_id AS "warehouseId",
                   item_condition AS "itemCondition", quantity, reason, status, expires_at AS "expiresAt",
                   created_at AS "createdAt"`,
        { replacements: { id: randomUUID(), ...input, expiresAt: input.expiresAt ?? null, actorId: actor.id }, type: QueryTypes.SELECT }
      );
      return hold;
    },

    async decideQualityHold(holdId, input, actor) {
      return db.transaction(async (transaction) => {
        const [current] = await db.query(
          `SELECT id, branch_id AS "branchId", product_id AS "productId", status FROM pos_quality_holds
           WHERE id = :holdId FOR UPDATE`,
          { replacements: { holdId }, type: QueryTypes.SELECT, transaction }
        );
        if (!current) throw new AppError(404, 'QUALITY_HOLD_NOT_FOUND', 'Quality hold tidak ditemukan');
        await assertBranchAccess(actor, current.branchId, transaction);
        await lockBranchProduct(transaction, current.branchId, current.productId);
        if ((input.status === 'approved' || input.status === 'rejected') && current.status !== 'pending') {
          throw new AppError(409, 'QUALITY_HOLD_ALREADY_DECIDED', 'Quality hold ini sudah diputuskan');
        }
        if (input.status === 'cleared' && current.status !== 'approved') {
          throw new AppError(409, 'QUALITY_HOLD_NOT_ACTIVE', 'Hanya hold yang disetujui yang dapat dibersihkan');
        }
        const [hold] = await db.query(
          `UPDATE pos_quality_holds SET status = :status, decision_note = :decisionNote,
             decided_by = :actorId, updated_at = now()
           WHERE id = :holdId
           RETURNING id, branch_id AS "branchId", product_id AS "productId", status,
                     decision_note AS "decisionNote", decided_by AS "decidedBy", updated_at AS "updatedAt"`,
          { replacements: { holdId, ...input, actorId: actor.id }, type: QueryTypes.SELECT, transaction }
        );
        return hold;
      });
    },

    async listDisplayStock(user, branchId) {
      await assertBranchAccess(user, branchId);
      return db.query(
        `SELECT d.product_id AS "productId", p.sku, p.name,
                d.stock_type AS "stockType", d.quantity, d.note,
                d.updated_at AS "updatedAt"
         FROM pos_display_stock d JOIN products p ON p.id = d.product_id
         WHERE d.branch_id = :branchId ORDER BY p.name, d.stock_type`,
        { replacements: { branchId }, type: QueryTypes.SELECT }
      );
    },

    async setDisplayStock(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      const stockType = input.stockType ?? 'display';
      const [stock] = await db.query(
        `INSERT INTO pos_display_stock (branch_id, product_id, stock_type, quantity, note, updated_by, updated_at)
         VALUES (:branchId, :productId, :stockType, :quantity, :note, :actorId, now())
         ON CONFLICT (branch_id, product_id, stock_type) DO UPDATE SET
           quantity = EXCLUDED.quantity, note = EXCLUDED.note,
           updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING branch_id AS "branchId", product_id AS "productId",
                   stock_type AS "stockType", quantity, note,
                   updated_at AS "updatedAt"`,
        { replacements: { ...input, stockType, actorId: actor.id }, type: QueryTypes.SELECT }
      );
      return stock;
    },

    async getMarkdownPolicy(user, branchId) {
      await assertBranchAccess(user, branchId);
      const [policy] = await db.query(
        `SELECT branch_id AS "branchId", max_markdown_percent AS "maxMarkdownPercent",
                minimum_margin_percent AS "minimumMarginPercent",
                approval_threshold_percent AS "approvalThresholdPercent",
                updated_at AS "updatedAt"
         FROM pos_markdown_policies WHERE branch_id = :branchId`,
        { replacements: { branchId }, type: QueryTypes.SELECT }
      );
      return policy ?? {
        branchId, maxMarkdownPercent: '30.00', minimumMarginPercent: '0.00',
        approvalThresholdPercent: '0.00', updatedAt: null
      };
    },

    async setMarkdownPolicy(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      const [policy] = await db.query(
        `INSERT INTO pos_markdown_policies
           (branch_id, max_markdown_percent, minimum_margin_percent, approval_threshold_percent, updated_by, updated_at)
         VALUES (:branchId, :maxMarkdownPercent, :minimumMarginPercent, :approvalThresholdPercent, :actorId, now())
         ON CONFLICT (branch_id) DO UPDATE SET
           max_markdown_percent = EXCLUDED.max_markdown_percent,
           minimum_margin_percent = EXCLUDED.minimum_margin_percent,
           approval_threshold_percent = EXCLUDED.approval_threshold_percent,
           updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING branch_id AS "branchId", max_markdown_percent AS "maxMarkdownPercent",
                   minimum_margin_percent AS "minimumMarginPercent",
                   approval_threshold_percent AS "approvalThresholdPercent",
                   updated_at AS "updatedAt"`,
        { replacements: { ...input, actorId: actor.id }, type: QueryTypes.SELECT }
      );
      return policy;
    },

    async listSubstitutes(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      if (productId) await assertProduct(productId);
      return db.query(
        `SELECT s.id, s.product_id AS "productId", p.sku AS "productSku", p.name AS "productName",
                s.substitute_product_id AS "substituteProductId", sp.sku AS "substituteSku",
                sp.name AS "substituteName", s.reason, s.active, s.approved_at AS "approvedAt"
         FROM pos_product_substitutes s
         JOIN products p ON p.id = s.product_id
         JOIN products sp ON sp.id = s.substitute_product_id
         WHERE s.branch_id = :branchId AND (:productId IS NULL OR s.product_id = :productId)
         ORDER BY p.name, sp.name`,
        { replacements: { branchId, productId: productId ?? null }, type: QueryTypes.SELECT }
      );
    },

    async createSubstitute(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProducts([input.productId, input.substituteProductId]);
      if (normalizeId(input.productId) === normalizeId(input.substituteProductId)) {
        throw new AppError(400, 'INVALID_SUBSTITUTE', 'Produk pengganti harus berbeda dari produk asal');
      }
      const [substitute] = await db.query(
        `INSERT INTO pos_product_substitutes
           (id, branch_id, product_id, substitute_product_id, reason, approved_by, created_by)
         VALUES (:id, :branchId, :productId, :substituteProductId, :reason, :actorId, :actorId)
         ON CONFLICT (branch_id, product_id, substitute_product_id) DO UPDATE SET
           reason = EXCLUDED.reason, active = true, approved_by = EXCLUDED.approved_by,
           approved_at = now()
         RETURNING id, branch_id AS "branchId", product_id AS "productId",
                   substitute_product_id AS "substituteProductId", reason, active,
                   approved_at AS "approvedAt"`,
        { replacements: { ...input, id: randomUUID(), actorId: actor.id }, type: QueryTypes.SELECT }
      );
      return substitute;
    },

    async deactivateSubstitute(substituteId, actor) {
      const [current] = await db.query(
        'SELECT id, branch_id AS "branchId" FROM pos_product_substitutes WHERE id = :substituteId',
        { replacements: { substituteId }, type: QueryTypes.SELECT }
      );
      if (!current) throw new AppError(404, 'SUBSTITUTE_NOT_FOUND', 'Substitusi tidak ditemukan');
      await assertBranchAccess(actor, current.branchId);
      const [substitute] = await db.query(
        `UPDATE pos_product_substitutes SET active = false
         WHERE id = :substituteId
         RETURNING id, active`,
        { replacements: { substituteId }, type: QueryTypes.SELECT }
      );
      return substitute;
    },

    async listShelfLayouts(user, branchId) {
      await assertBranchAccess(user, branchId);
      return db.query(
        `SELECT id, branch_id AS "branchId", name, zone, placements,
                updated_at AS "updatedAt"
         FROM pos_shelf_layouts WHERE branch_id = :branchId ORDER BY zone, name`,
        { replacements: { branchId }, type: QueryTypes.SELECT }
      );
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
      const [layout] = await db.query(
        `INSERT INTO pos_shelf_layouts (id, branch_id, name, zone, placements, updated_by)
         VALUES (:id, :branchId, :name, :zone, CAST(:placements AS jsonb), :actorId)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, zone = EXCLUDED.zone, placements = EXCLUDED.placements,
           updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING id, branch_id AS "branchId", name, zone, placements,
                   updated_at AS "updatedAt"`,
        {
          replacements: {
            id: layoutId ?? randomUUID(), ...input,
            placements: JSON.stringify(input.placements), actorId: actor.id
          },
          type: QueryTypes.SELECT
        }
      );
      return layout;
    },

    async listShelfInspections(layoutId, user) {
      await getLayout(layoutId, user);
      return db.query(
        `SELECT id, checklist, notes, inspected_by AS "inspectedBy",
                inspected_at AS "inspectedAt"
         FROM pos_shelf_inspections WHERE layout_id = :layoutId
         ORDER BY inspected_at DESC LIMIT 50`,
        { replacements: { layoutId }, type: QueryTypes.SELECT }
      );
    },

    async createShelfInspection(layoutId, input, actor) {
      await getLayout(layoutId, actor);
      const [inspection] = await db.query(
        `INSERT INTO pos_shelf_inspections (id, layout_id, checklist, notes, inspected_by)
         VALUES (:id, :layoutId, CAST(:checklist AS jsonb), :notes, :actorId)
         RETURNING id, layout_id AS "layoutId", checklist, notes,
                   inspected_at AS "inspectedAt"`,
        {
          replacements: {
            id: randomUUID(), layoutId, checklist: JSON.stringify(input.checklist),
            notes: input.notes ?? null, actorId: actor.id
          },
          type: QueryTypes.SELECT
        }
      );
      return inspection;
    },

    async getReadiness(user, branchId, productId) {
      await assertBranchAccess(user, branchId);
      await assertProduct(productId);
      const [readiness] = await db.query(
        `SELECT checklist, updated_at AS "updatedAt"
         FROM pos_product_readiness WHERE branch_id = :branchId AND product_id = :productId`,
        { replacements: { branchId, productId }, type: QueryTypes.SELECT }
      );
      return {
        branchId, productId,
        checklist: readiness?.checklist ?? Object.fromEntries(readinessKeys.map((key) => [key, false])),
        updatedAt: readiness?.updatedAt ?? null
      };
    },

    async setReadiness(input, actor) {
      await assertBranchAccess(actor, input.branchId);
      await assertProduct(input.productId);
      const [readiness] = await db.query(
        `INSERT INTO pos_product_readiness (branch_id, product_id, checklist, updated_by, updated_at)
         VALUES (:branchId, :productId, CAST(:checklist AS jsonb), :actorId, now())
         ON CONFLICT (branch_id, product_id) DO UPDATE SET
           checklist = EXCLUDED.checklist, updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING branch_id AS "branchId", product_id AS "productId", checklist,
                   updated_at AS "updatedAt"`,
        {
          replacements: {
            ...input,
            checklist: JSON.stringify(Object.fromEntries(readinessKeys.map((key) => [key, input.checklist[key] === true]))),
            actorId: actor.id
          },
          type: QueryTypes.SELECT
        }
      );
      return readiness;
    },

    async previewCatalog(user, branchId, search = '') {
      await assertBranchAccess(user, branchId);
      return db.query(
        `SELECT p.id AS "productId", p.sku, p.name, p.barcode,
                p.sale_price AS "regularPrice", p.unit,
                CASE WHEN EXISTS (
                  SELECT 1 FROM pos_quality_holds h
                  WHERE h.branch_id = :branchId AND h.product_id = p.id
                    AND h.status = 'approved'
                    AND (h.expires_at IS NULL OR h.expires_at > now())
                ) THEN 'hold' ELSE COALESCE(s.status, 'sellable') END AS status,
                CASE WHEN s.status = 'clearance' THEN s.markdown_price ELSE p.sale_price END AS "sellPrice",
                d.quantity AS "displayQuantity",
                EXISTS (
                  SELECT 1 FROM pos_product_substitutes sub
                  WHERE sub.branch_id = :branchId AND sub.product_id = p.id AND sub.active = true
                ) AS "hasSubstitutes"
         FROM products p
         LEFT JOIN pos_branch_product_status s ON s.branch_id = :branchId AND s.product_id = p.id
         LEFT JOIN pos_display_stock d ON d.branch_id = :branchId AND d.product_id = p.id AND d.stock_type = 'display'
         WHERE p.active = true AND (:search = '' OR p.name ILIKE :pattern OR p.sku ILIKE :pattern OR p.barcode = :search)
         ORDER BY p.name, p.sku LIMIT 100`,
        { replacements: { branchId, search, pattern: `%${search}%` }, type: QueryTypes.SELECT }
      );
    },

    async recordBlockedCheckoutAttempts(events) {
      if (!events.length) return;
      await db.transaction(async (transaction) => {
        for (const event of events) {
          await db.query(
            `INSERT INTO pos_blocked_checkout_events
               (id, attempt_id, branch_id, product_id, attempted_by, quantity, channel, reason)
             VALUES (:id, :attemptId, :branchId, :productId, :attemptedBy, :quantity, :channel, :reason)`,
            {
              replacements: { id: randomUUID(), ...event },
              transaction
            }
          );
        }
      });
    },

    async listBlockedCheckoutEvents(user, { branchId, from, to, page = 1, limit = 100 }) {
      const branchIds = await getUserBranchIds(user);
      if (branchId) await assertBranchAccess(user, branchId);
      if (branchIds !== null && !branchIds.length) return [];

      const filters = [];
      const replacements = { limit, offset: (page - 1) * limit };
      if (branchId) {
        filters.push('e.branch_id = :branchId');
        replacements.branchId = branchId;
      }
      if (branchIds !== null) {
        filters.push('e.branch_id IN (:branchIds)');
        replacements.branchIds = branchIds;
      }
      if (from) {
        filters.push('e.attempted_at >= CAST(:from AS date)');
        replacements.from = from;
      }
      if (to) {
        filters.push("e.attempted_at < (CAST(:to AS date) + INTERVAL '1 day')");
        replacements.to = to;
      }
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      return db.query(
        `SELECT e.id, e.attempt_id AS "attemptId", e.branch_id AS "branchId",
                b.code AS "branchCode", b.name AS "branchName",
                e.product_id AS "productId", p.sku, p.name AS "productName",
                e.attempted_by AS "attemptedBy", u.name AS "attemptedByName",
                e.quantity, e.channel, e.reason, e.attempted_at AS "attemptedAt"
         FROM pos_blocked_checkout_events e
         JOIN store_branches b ON b.id = e.branch_id
         JOIN products p ON p.id = e.product_id
         LEFT JOIN users u ON u.id = e.attempted_by
         ${where}
         ORDER BY e.attempted_at DESC, e.id DESC
         LIMIT :limit OFFSET :offset`,
        { replacements, type: QueryTypes.SELECT }
      );
    },

    async assertCheckoutProducts(productIds, warehouseId, transaction, quantityByProduct = new Map()) {
      const quantities = new Map([...quantityByProduct].map(([id, quantity]) => [normalizeId(id), quantity]));
      const [warehouse] = await db.query(
        `SELECT branch_id AS "branchId" FROM inventory_warehouses
         WHERE active = true AND id = COALESCE(
           :warehouseId,
           (SELECT default_warehouse_id FROM inventory_settings WHERE id = 'default'),
           (SELECT id FROM inventory_warehouses WHERE is_pos_default = true AND active = true LIMIT 1)
         )`,
        { replacements: { warehouseId: warehouseId ?? null }, type: QueryTypes.SELECT, transaction }
      );
      if (!warehouse) return new Map();
      const orderedIds = [...productIds].sort((a, b) => normalizeId(a).localeCompare(normalizeId(b)));
      for (const productId of orderedIds) {
        await lockBranchProduct(transaction, warehouse.branchId, productId);
      }
      const rows = await db.query(
        `SELECT :branchId AS "branchId", p.id AS "productId", p.sku,
                p.sale_price AS "salePrice", s.status,
                s.markdown_price AS "markdownPrice",
                EXISTS (
                  SELECT 1 FROM pos_quality_holds h
                  WHERE h.branch_id = :branchId AND h.product_id = p.id
                    AND h.status = 'approved'
                    AND (h.expires_at IS NULL OR h.expires_at > now())
                ) AS "qualityHeld"
         FROM products p
         LEFT JOIN pos_branch_product_status s ON s.branch_id = :branchId AND s.product_id = p.id
         WHERE p.id IN (:productIds)`,
        { replacements: { branchId: warehouse.branchId, productIds }, type: QueryTypes.SELECT, transaction }
      );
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
