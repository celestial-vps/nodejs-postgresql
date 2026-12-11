import { createHash, randomUUID } from 'node:crypto';
import { Op, QueryTypes, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  CashierShift,
  PosShiftNote,
  Customer,
  PaymentSettlementImport,
  PaymentSettlementRow,
  PosOfflineSubmission,
  PosBusinessPolicy,
  PosPriceRule,
  PosPromotion,
  Product,
  Sale,
  SaleItem,
  InventoryWarehouse
} from '../config/models.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { AppError } from '../utils/errors.js';
import { fromCents, toCents } from '../utils/money.js';
import { resolveCurrentPriceRules } from './pos-price-rules.js';
import { createXenditTransactionClient } from './xendit-transaction-client.js';

const plain = (value) => value?.get ? value.get({ plain: true }) : value;
const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
};
const fingerprint = (value) => createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
const idempotencyConflict = () => new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Offline key was already used with a different sale');
const fromSignedCents = (cents) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

function parseCsvRow(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      cells.push(value.trim());
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new AppError(400, 'INVALID_SETTLEMENT_CSV', 'CSV contains an unclosed quoted field');
  cells.push(value.trim());
  return cells;
}

function parseSettlementCsv(csv) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2 || lines.length > 2001) {
    throw new AppError(400, 'INVALID_SETTLEMENT_CSV', 'CSV must contain a header and 1-2000 settlement rows');
  }
  const headers = parseCsvRow(lines.shift()).map((value) => value.toLowerCase());
  for (const required of ['reference', 'payment_method', 'amount']) {
    if (!headers.includes(required)) throw new AppError(400, 'INVALID_SETTLEMENT_CSV', `CSV is missing the ${required} column`);
  }
  const column = Object.fromEntries(headers.map((header, index) => [header, index]));
  return lines.map((line, index) => {
    const cells = parseCsvRow(line);
    const reference = cells[column.reference];
    const paymentMethod = cells[column.payment_method];
    const amountText = cells[column.amount];
    const paidAt = column.paid_at === undefined ? null : cells[column.paid_at] || null;
    if (!reference || !['cash', 'bank_transfer', 'card', 'qris', 'edc'].includes(paymentMethod)) {
      throw new AppError(400, 'INVALID_SETTLEMENT_CSV', `CSV row ${index + 2} has an invalid reference or payment method`);
    }
    let amount;
    try {
      amount = fromCents(toCents(amountText));
    } catch {
      throw new AppError(400, 'INVALID_SETTLEMENT_CSV', `CSV row ${index + 2} has an invalid amount`);
    }
    if (paidAt && Number.isNaN(Date.parse(paidAt))) {
      throw new AppError(400, 'INVALID_SETTLEMENT_CSV', `CSV row ${index + 2} has an invalid paid_at date`);
    }
    return { rowNumber: index + 2, reference, paymentMethod, amount, paidAt };
  });
}

export function createPosExtendedService({
  db = sequelize,
  models = {
    CashierShift, PosShiftNote, Customer, PaymentSettlementImport, PaymentSettlementRow,
    PosOfflineSubmission, PosBusinessPolicy, PosPriceRule, PosPromotion,
    Product, Sale, SaleItem, InventoryWarehouse
  },
  saleCreator,
  xenditTransactionProvider = createXenditTransactionClient()
} = {}) {
  async function assertWarehouseBranchAccess(warehouseId, branchIds, transaction) {
    if (!Array.isArray(branchIds)) return;
    const warehouse = await models.InventoryWarehouse.findByPk(warehouseId, { attributes: ['id', 'branchId'], transaction });
    if (!warehouse || !branchIds.some((id) => String(id).toLowerCase() === String(warehouse.branchId).toLowerCase())) {
      throw new AppError(404, 'POS_WAREHOUSE_NOT_FOUND', 'Gudang tidak ditemukan');
    }
  }

  async function requireOpenShift(shiftId, userId, transaction) {
    const shift = await models.CashierShift.findOne({
      where: { id: shiftId, userId, status: 'open' },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!shift) throw new AppError(409, 'CASHIER_SHIFT_CLOSED', 'Cashier shift is closed or belongs to another user');
    return shift;
  }

  return {
    async getCurrentShift(userId) {
      const shift = await models.CashierShift.findOne({
        where: { userId, status: 'open' },
        order: [['openedAt', 'DESC']]
      });
      return plain(shift);
    },

    async listShiftNotes({ shiftId, userId, requester, branchIds = null }) {
      const shift = await models.CashierShift.findByPk(shiftId);
      if (!shift || (requester.role !== 'admin' && shift.userId !== userId)) {
        throw new AppError(404, 'CASHIER_SHIFT_NOT_FOUND', 'Shift kasir tidak ditemukan');
      }
      await assertWarehouseBranchAccess(shift.warehouseId, requester.role === 'admin' ? branchIds : null);
      return (await models.PosShiftNote.findAll({
        where: { cashierShiftId: shiftId }, order: [['createdAt', 'ASC']]
      })).map(plain);
    },

    async createShiftNote({ shiftId, userId, requester, note, branchIds = null }) {
      return db.transaction(async (transaction) => {
        const shift = await models.CashierShift.findByPk(shiftId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!shift || (requester.role !== 'admin' && shift.userId !== userId)) {
          throw new AppError(404, 'CASHIER_SHIFT_NOT_FOUND', 'Shift kasir tidak ditemukan');
        }
        await assertWarehouseBranchAccess(shift.warehouseId, requester.role === 'admin' ? branchIds : null, transaction);
        if (shift.status !== 'open') throw new AppError(409, 'CASHIER_SHIFT_CLOSED', 'Catatan hanya dapat ditambahkan pada shift terbuka');
        return plain(await models.PosShiftNote.create({
          id: randomUUID(), cashierShiftId: shiftId, userId, note: note.trim(), createdAt: new Date()
        }, { transaction }));
      });
    },

    async openShift({ userId, warehouseId, openingFloat, openingNote }) {
      try {
        return await db.transaction(async (transaction) => {
          if (warehouseId) {
            const warehouse = await models.InventoryWarehouse.findByPk(warehouseId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Warehouse does not exist or is inactive');
          }
          const shift = await models.CashierShift.create({
            id: randomUUID(),
            userId,
            warehouseId: warehouseId ?? null,
            openingFloat,
            openingNote: openingNote || null,
            openedAt: new Date(),
            status: 'open'
          }, { transaction });
          return plain(shift);
        });
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw new AppError(409, 'CASHIER_SHIFT_ALREADY_OPEN', 'This cashier already has an open shift');
        }
        throw error;
      }
    },

    async closeShift({ id, userId, requester, countedCash, cashDenominations, closingNote }) {
      if (cashDenominations) {
        const denominationTotal = cashDenominations.reduce(
          (total, item) => total + item.denomination * item.count,
          0
        );
        if (toCents(String(denominationTotal)) !== toCents(String(countedCash))) {
          throw new AppError(400, 'CASH_COUNT_MISMATCH', 'Jumlah pecahan tidak sama dengan total kas yang dihitung');
        }
      }
      return db.transaction(async (transaction) => {
        const shift = await models.CashierShift.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!shift || (requester.role !== 'admin' && shift.userId !== userId)) {
          throw new AppError(404, 'CASHIER_SHIFT_NOT_FOUND', 'Cashier shift not found');
        }
        await assertWarehouseBranchAccess(shift.warehouseId, requester.role === 'admin' ? requester.branchIds : null, transaction);
        if (shift.status !== 'open') throw new AppError(409, 'CASHIER_SHIFT_ALREADY_CLOSED', 'Cashier shift is already closed');
        const [salesTotal, giftCardTotal, storeCreditTotal] = await Promise.all([
          db.query(`SELECT COALESCE(SUM(CASE
              WHEN payment_method = 'cash' THEN total
              WHEN payment_method = 'mixed' THEN (
                SELECT COALESCE(SUM((tender->>'amount')::numeric), 0)
                FROM jsonb_array_elements(payment_breakdown) tender
                WHERE tender->>'method' = 'cash'
              )
              ELSE 0 END), 0)::numeric(14,2)::text AS total
            FROM sales WHERE cashier_shift_id = :shiftId AND status = 'done'`, {
            replacements: { shiftId: id }, type: QueryTypes.SELECT, transaction
          }).then((rows) => rows[0]?.total),
          models.Sale.sum('giftCardAmount', {
            where: { cashierShiftId: id, status: 'done', paymentMethod: 'cash' },
            transaction
          }),
          models.Sale.sum('storeCreditAmount', {
            where: { cashierShiftId: id, status: 'done', paymentMethod: 'cash' },
            transaction
          })
        ]);
        const returnsTotal = await db.query(
          `SELECT COALESCE(SUM(sr.refund_amount), 0)::numeric(12,2) AS total
           FROM sale_returns sr
           INNER JOIN sales s ON s.id = sr.sale_id
           WHERE s.cashier_shift_id = :shiftId AND sr.refund_payment_method = 'cash'`,
          { replacements: { shiftId: id }, type: QueryTypes.SELECT, transaction }
        );
        const expectedCents =
          toCents(String(shift.openingFloat)) +
          toCents(String(salesTotal ?? '0.00')) -
          toCents(String(giftCardTotal ?? '0.00')) -
          toCents(String(storeCreditTotal ?? '0.00')) -
          toCents(String(returnsTotal[0]?.total ?? '0.00'));
        const expected = fromSignedCents(expectedCents);
        const difference = fromSignedCents(toCents(String(countedCash)) - expectedCents);
        await shift.update({
          status: 'closed',
          expectedCash: expected,
          countedCash,
          cashDenominations: cashDenominations ?? null,
          cashDifference: difference,
          closingNote: closingNote || null,
          closedAt: new Date()
        }, { transaction });
        return plain(shift);
      });
    },

    async listShifts({ page = 1, limit = 20 } = {}, branchIds = null) {
      const warehouseIds = Array.isArray(branchIds)
        ? (await models.InventoryWarehouse.findAll({ where: { branchId: { [Op.in]: branchIds } }, attributes: ['id'] })).map((warehouse) => warehouse.id)
        : null;
      const result = await models.CashierShift.findAndCountAll({
        include: [{ model: models.InventoryWarehouse, as: 'warehouse', required: Array.isArray(branchIds), ...(Array.isArray(branchIds) ? { where: { id: { [Op.in]: warehouseIds } } } : {}) }],
        order: [['openedAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async listPromotions({ activeOnly = false } = {}) {
      const now = new Date();
      const where = activeOnly
        ? { active: true, startsAt: { [Op.lte]: now }, endsAt: { [Op.gt]: now } }
        : {};
      return (await models.PosPromotion.findAll({ where, order: [['startsAt', 'DESC']], limit: 200 })).map(plain);
    },

    async createPromotion(input, actorId) {
      const promotion = await models.PosPromotion.create({
        ...input,
        code: input.code || null,
        createdBy: actorId
      });
      return plain(promotion);
    },

    async getBusinessPolicy() {
      const policy = await models.PosBusinessPolicy.findByPk(1);
      if (!policy) throw new Error('POS business policy is missing; apply database migration 028-pos-business-policies');
      return plain(policy);
    },

    async updateBusinessPolicy(input, actorId) {
      const policy = await models.PosBusinessPolicy.findByPk(1);
      if (!policy) throw new Error('POS business policy is missing; apply database migration 028-pos-business-policies');
      await policy.update({ ...input, updatedBy: actorId, updatedAt: new Date() });
      return plain(policy);
    },

    async simulatePriceChange({ productId, unitPrice, expectedMonthlyUnits, priceElasticity }) {
      const product = await models.Product.findByPk(productId);
      if (!product?.active) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan atau nonaktif');
      const policy = await models.PosBusinessPolicy.findByPk(1);
      if (!policy) throw new Error('POS business policy is missing; apply database migration 028-pos-business-policies');

      const costCents = toCents(product.costPrice);
      const currentPriceCents = toCents(product.salePrice);
      const proposedPriceCents = toCents(unitPrice);
      const currentMarginExact = currentPriceCents > 0
        ? ((currentPriceCents - costCents) / currentPriceCents) * 100
        : null;
      const proposedMarginExact = ((proposedPriceCents - costCents) / proposedPriceCents) * 100;
      const currentMarginPercent = currentMarginExact === null ? null : Number(currentMarginExact.toFixed(2));
      const proposedMarginPercent = Number(proposedMarginExact.toFixed(2));
      const minimumMarginPercent = Number(policy.minimumMarginPercent ?? 0);
      const result = {
        productId: product.id,
        currentPrice: fromCents(currentPriceCents),
        proposedPrice: fromCents(proposedPriceCents),
        costPrice: fromCents(costCents),
        grossProfit: fromSignedCents(proposedPriceCents - costCents),
        currentMarginPercent,
        proposedMarginPercent,
        minimumMarginPercent,
        belowMinimumMargin: proposedMarginExact < minimumMarginPercent
      };
      if (expectedMonthlyUnits !== undefined && priceElasticity !== undefined) {
        const currentUnits = Number(expectedMonthlyUnits);
        const elasticity = Number(priceElasticity);
        if (!Number.isFinite(currentUnits) || currentUnits <= 0 ||
            !Number.isFinite(elasticity) || elasticity < -5 || elasticity > 0 ||
            currentPriceCents <= 0) {
          throw new AppError(400, 'INVALID_PRICE_SIMULATION_ASSUMPTIONS', 'Asumsi volume atau elastisitas harga tidak valid');
        }
        const volumeFactor = (proposedPriceCents / currentPriceCents) ** elasticity;
        const projectedUnits = currentUnits * volumeFactor;
        result.assumptions = { expectedMonthlyUnits: currentUnits, priceElasticity: elasticity };
        result.currentScenario = {
          expectedMonthlyUnits: Number(currentUnits.toFixed(2)),
          revenue: fromSignedCents(Math.round(currentUnits * currentPriceCents)),
          grossProfit: fromSignedCents(Math.round(currentUnits * (currentPriceCents - costCents)))
        };
        result.proposedScenario = {
          expectedMonthlyUnits: Number(projectedUnits.toFixed(2)),
          revenue: fromSignedCents(Math.round(projectedUnits * proposedPriceCents)),
          grossProfit: fromSignedCents(Math.round(projectedUnits * (proposedPriceCents - costCents)))
        };
      }
      return result;
    },

    async listPriceRules({ page = 1, limit = 100, productId, customerId, channel, warehouseId, active } = {}) {
      const result = await models.PosPriceRule.findAndCountAll({
        where: {
          ...(productId ? { productId } : {}),
          ...(customerId ? { customerId } : {}),
          ...(channel ? { channel } : {}),
          ...(warehouseId ? { warehouseId } : {}),
          ...(active === undefined ? {} : { active })
        },
        order: [['effectiveFrom', 'DESC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
      return { data: result.rows.map(plain), pagination: { page, limit, total: result.count } };
    },

    async quoteCurrentPrices({ productIds, customerId, channel, warehouseId, requester }) {
      if (requester?.role === 'salesman' && customerId) {
        const customer = await models.Customer.findOne({
          where: { id: customerId, salesmanId: requester.id, active: true }
        });
        if (!customer) throw new AppError(403, 'CUSTOMER_NOT_ASSIGNED', 'Customer is not assigned to this salesman');
      }
      const rules = await resolveCurrentPriceRules({
        productIds,
        channel,
        customerId,
        warehouseId,
        model: models.PosPriceRule
      });
      return [...rules.values()].map((rule) => ({
        productId: rule.productId,
        priceRuleId: rule.id,
        unitPrice: rule.unitPrice,
        minimumQuantity: rule.minimumQuantity ?? 1
      }));
    },

    async createPriceRule(input, actorId) {
      return db.transaction(async (transaction) => {
        const product = await models.Product.findByPk(input.productId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!product?.active) throw new AppError(400, 'INVALID_PRODUCT', 'Produk tidak ditemukan atau nonaktif');
        if (input.customerId) {
          const customer = await models.Customer.findByPk(input.customerId, { transaction });
          if (!customer?.active) throw new AppError(400, 'INVALID_CUSTOMER', 'Customer tidak ditemukan atau nonaktif');
        }
        if (input.warehouseId) {
          const warehouse = await models.InventoryWarehouse.findByPk(input.warehouseId, { transaction });
          if (!warehouse?.active) throw new AppError(400, 'INVALID_WAREHOUSE', 'Gudang tidak ditemukan atau nonaktif');
        }
        const existing = await models.PosPriceRule.findAll({
          where: {
            productId: input.productId,
            customerId: input.customerId ?? null,
            channel: input.channel,
            warehouseId: input.warehouseId ?? null,
            active: true
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        const newFrom = input.effectiveFrom;
        const newTo = input.effectiveTo ?? '9999-12-31';
        const overlaps = existing.some((rule) =>
          rule.effectiveFrom <= newTo && (rule.effectiveTo ?? '9999-12-31') >= newFrom
        );
        if (overlaps) {
          throw new AppError(409, 'POS_PRICE_RULE_OVERLAP', 'Rentang harga aktif untuk produk, kanal, dan gudang ini bertumpang tindih');
        }
        return plain(await models.PosPriceRule.create({
          id: randomUUID(),
          ...input,
          customerId: input.customerId ?? null,
          warehouseId: input.warehouseId ?? null,
          active: true,
          createdBy: actorId
        }, { transaction }));
      });
    },

    async archivePriceRule(id) {
      const rule = await models.PosPriceRule.findByPk(id);
      if (!rule) throw new AppError(404, 'POS_PRICE_RULE_NOT_FOUND', 'Aturan harga tidak ditemukan');
      if (!rule.active) return plain(rule);
      await rule.update({ active: false });
      return plain(rule);
    },

    async enqueueOfflineSale({ userId, idempotencyKey, sale }) {
      const { error, value } = requestSchemas.saleCreate.validate(sale, { abortEarly: false, convert: true });
      if (error) throw new AppError(400, 'INVALID_OFFLINE_SALE', error.details.map((detail) => detail.message).join('; '));
      if (value.paymentMethod !== 'cash' || value.giftCardCode) {
        throw new AppError(409, 'OFFLINE_CASH_ONLY', 'Mode offline hanya mendukung pembayaran tunai');
      }
      const requestHash = fingerprint(value);
      const existing = await models.PosOfflineSubmission.findOne({ where: { userId, idempotencyKey } });
      if (existing) {
        if (existing.requestHash !== requestHash) throw idempotencyConflict();
        return plain(existing);
      }
      try {
        const queued = await models.PosOfflineSubmission.create({
          id: randomUUID(),
          userId,
          idempotencyKey,
          requestHash,
          payload: value,
          status: 'queued'
        });
        return plain(queued);
      } catch (error) {
        if (!(error instanceof UniqueConstraintError)) throw error;
        const raced = await models.PosOfflineSubmission.findOne({ where: { userId, idempotencyKey } });
        if (!raced || raced.requestHash !== requestHash) throw idempotencyConflict();
        return plain(raced);
      }
    },

    async listOfflineSubmissions({ userId, requester, page = 1, limit = 20 } = {}) {
      const where = requester.role === 'admin' ? {} : { userId };
      const result = await models.PosOfflineSubmission.findAndCountAll({
        where,
        include: [{ model: models.Sale, as: 'sale', required: false, attributes: ['id', 'status', 'paymentReference'] }],
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
      return {
        data: result.rows.map((row) => {
          const entry = plain(row);
          if (entry.sale?.status === 'done') entry.status = 'completed';
          else if (entry.sale?.status === 'waiting') entry.status = 'payment_pending';
          else if (entry.sale?.status === 'failed') entry.status = 'failed';
          return entry;
        }),
        pagination: { page, limit, total: result.count }
      };
    },

    async syncOfflineSubmission({ id, userId, requester }) {
      if (typeof saleCreator !== 'function') throw new Error('Offline sync requires a sale creator');
      const row = await db.transaction(async (transaction) => {
        const submission = await models.PosOfflineSubmission.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!submission || (requester.role !== 'admin' && submission.userId !== userId)) {
          throw new AppError(404, 'OFFLINE_SUBMISSION_NOT_FOUND', 'Offline transaction not found');
        }
        if (submission.saleId || ['submitted', 'payment_pending', 'completed'].includes(submission.status)) {
          return { submission: plain(submission), shouldSync: false };
        }
        if (submission.status === 'needs_review') {
          throw new AppError(409, 'OFFLINE_REQUIRES_REVIEW', 'Transaksi offline memerlukan pemeriksaan dan harus dibuat ulang setelah dikoreksi');
        }
        if (submission.status === 'syncing' &&
            submission.lastAttemptAt &&
            Date.now() - new Date(submission.lastAttemptAt).getTime() < 5 * 60 * 1000) {
          throw new AppError(409, 'OFFLINE_SYNC_IN_PROGRESS', 'Offline transaction synchronization is already in progress');
        }
        await submission.update({
          status: 'syncing',
          attempts: submission.attempts + 1,
          lastAttemptAt: new Date(),
          errorCode: null,
          errorMessage: null
        }, { transaction });
        return { submission: plain(submission), shouldSync: true };
      });
      if (!row.shouldSync) return row.submission;
      const requestKey = row.submission.idempotencyKey;
      try {
        if (row.submission.payload.paymentMethod !== 'cash' || row.submission.payload.giftCardCode) {
          throw new AppError(409, 'OFFLINE_CASH_ONLY', 'Transaksi offline non-tunai memerlukan pemeriksaan dan harus dibuat ulang saat online');
        }
        const sale = await saleCreator({
          input: row.submission.payload,
          userId: row.submission.userId,
          requester,
          idempotencyKey: requestKey
        });
        const status = sale.status === 'done' ? 'completed'
          : sale.status === 'failed' ? 'failed'
            : 'payment_pending';
        await models.PosOfflineSubmission.update({
          saleId: sale.id,
          status,
          errorCode: sale.status === 'failed' ? 'PAYMENT_FAILED' : null,
          errorMessage: sale.failureReason ?? null
        }, { where: { id } });
        return plain(await models.PosOfflineSubmission.findByPk(id));
      } catch (error) {
        const code = error.code ?? error.name ?? 'OFFLINE_SYNC_FAILED';
        const message = String(error.message ?? 'Offline transaction could not be synchronized').slice(0, 500);
        const requiresReview = Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
        await models.PosOfflineSubmission.update({
          status: requiresReview ? 'needs_review' : 'queued',
          errorCode: String(code).slice(0, 80),
          errorMessage: message
        }, { where: { id } });
        return plain(await models.PosOfflineSubmission.findByPk(id));
      }
    },

    async importSettlementCsv({ sourceName, csv, actorId }) {
      const rows = parseSettlementCsv(csv);
      return db.transaction(async (transaction) => {
        const imported = await models.PaymentSettlementImport.create({
          id: randomUUID(),
          sourceName,
          importedBy: actorId,
          importedAt: new Date(),
          rowCount: rows.length
        }, { transaction });
        let matchedCount = 0;
        const settlementRows = [];
        const seenReferences = new Set();
        for (const row of rows) {
          if (seenReferences.has(row.reference)) {
            settlementRows.push({
              id: randomUUID(),
              importId: imported.id,
              rowNumber: row.rowNumber,
              externalReference: row.reference,
              paymentMethod: row.paymentMethod,
              amount: row.amount,
              paidAt: row.paidAt ? new Date(row.paidAt) : null,
              saleId: null,
              status: 'unmatched',
              note: 'Duplicate external reference in this CSV'
            });
            continue;
          }
          seenReferences.add(row.reference);
          const previouslyMatched = typeof models.PaymentSettlementRow.findOne === 'function'
            ? await models.PaymentSettlementRow.findOne({
                where: { externalReference: row.reference, status: 'matched' },
                transaction
              })
            : null;
          if (previouslyMatched) {
            settlementRows.push({
              id: randomUUID(),
              importId: imported.id,
              rowNumber: row.rowNumber,
              externalReference: row.reference,
              paymentMethod: row.paymentMethod,
              amount: row.amount,
              paidAt: row.paidAt ? new Date(row.paidAt) : null,
              saleId: previouslyMatched.saleId ?? null,
              status: 'unmatched',
              note: 'External reference already appears in a prior matched import'
            });
            continue;
          }
          const sale = await models.Sale.findOne({
            where: { [Op.or]: [{ paymentReference: row.reference }, { id: row.reference }] },
            transaction,
            lock: transaction.LOCK.SHARE
          });
          let status = 'unmatched';
          let note = null;
          const matchedTender = sale?.paymentMethod === 'mixed'
            ? sale.paymentBreakdown?.find((tender) => tender.method === row.paymentMethod)
            : null;
          if (!sale) note = 'No matching sale/reference';
          else if (sale.status !== 'done') note = `Sale status is ${sale.status}; CSV does not confirm payment`;
          else if (sale.paymentMethod === 'mixed' ? !matchedTender : sale.paymentMethod !== row.paymentMethod) note = 'Payment method mismatch';
          else if (toCents(String(matchedTender?.amount ?? sale.total)) !== toCents(row.amount)) {
            status = 'amount_mismatch';
            note = `Payment amount ${matchedTender?.amount ?? sale.total} differs from imported amount ${row.amount}`;
          } else {
            status = 'matched';
            matchedCount += 1;
          }
          settlementRows.push({
            id: randomUUID(),
            importId: imported.id,
            rowNumber: row.rowNumber,
            externalReference: row.reference,
            paymentMethod: row.paymentMethod,
            amount: row.amount,
            paidAt: row.paidAt ? new Date(row.paidAt) : null,
            saleId: sale?.id ?? null,
            status,
            note
          });
        }
        await models.PaymentSettlementRow.bulkCreate(settlementRows, { transaction });
        await imported.update({
          matchedCount,
          unmatchedCount: rows.length - matchedCount
        }, { transaction });
        return plain(await models.PaymentSettlementImport.findByPk(imported.id, {
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction
        }));
      });
    },

    async syncXenditSettlements({ from, to, idempotencyKey, actorId }) {
      const requestHash = fingerprint({ from, to });
      const findExistingImport = () => models.PaymentSettlementImport.findOne({
        where: { providerSyncKey: idempotencyKey },
        include: [{ model: models.PaymentSettlementRow, as: 'rows' }]
      });
      const checkExistingHash = (existing) => {
        if (existing.providerSyncHash !== requestHash) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah digunakan untuk rentang tanggal lain');
        }
        return plain(existing);
      };
      const existing = await findExistingImport();
      if (existing) return checkExistingHash(existing);

      const transactions = await xenditTransactionProvider.listTransactions({ from, to });
      const payments = transactions.filter((item) =>
        item.cashflow === 'MONEY_IN' && item.status === 'SUCCESS'
      );
      const providerTransactionIds = payments
        .map((item) => item.id)
        .filter((id) => typeof id === 'string' && id);
      const previouslyImportedTransactions = providerTransactionIds.length &&
          typeof models.PaymentSettlementRow.findAll === 'function'
        ? await models.PaymentSettlementRow.findAll({
            where: { providerTransactionId: { [Op.in]: providerTransactionIds } },
            attributes: ['providerTransactionId']
          })
        : [];
      const previouslyImportedIds = new Set(previouslyImportedTransactions.map((row) => row.providerTransactionId));
      const referenceValues = [...new Set(payments.flatMap((item) =>
        [item.reference_id, item.product_id].filter((value) => typeof value === 'string' && value)
      ))];
      const saleIds = referenceValues.filter((value) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
      );
      const lookupConditions = [
        ...(saleIds.length ? [{ id: { [Op.in]: saleIds } }] : []),
        ...(referenceValues.length ? [{ paymentReference: { [Op.in]: referenceValues } }] : [])
      ];
      const sales = lookupConditions.length
        ? await models.Sale.findAll({
            where: { [Op.or]: lookupConditions },
            attributes: ['id', 'status', 'paymentReference', 'total']
          })
        : [];
      const saleById = new Map(sales.map((sale) => [sale.id, sale]));
      const saleByPaymentReference = new Map(sales.filter((sale) => sale.paymentReference)
        .map((sale) => [sale.paymentReference, sale]));
      const resolved = payments.map((item) => {
        const saleByReference = saleById.get(item.reference_id);
        const saleByInvoice = saleByPaymentReference.get(item.product_id);
        const referenceMismatch = saleByReference && saleByInvoice &&
          saleByReference.id !== saleByInvoice.id;
        return {
          item,
          sale: referenceMismatch ? null : saleByReference ?? saleByInvoice ?? null,
          referenceMismatch
        };
      });
      const saleMatchCounts = new Map();
      for (const entry of resolved) {
        if (entry.sale) saleMatchCounts.set(entry.sale.id, (saleMatchCounts.get(entry.sale.id) ?? 0) + 1);
      }

      const rows = [];
      const seenProviderTransactionIds = new Set();
      let matchedCount = 0;
      for (const [index, entry] of resolved.entries()) {
        const { item, sale, referenceMismatch } = entry;
        const reference = item.reference_id || item.product_id || item.id;
        if (typeof item.id !== 'string' || typeof reference !== 'string' ||
            typeof item.currency !== 'string' || !Number.isFinite(Number(item.amount))) {
          throw new AppError(502, 'XENDIT_INVALID_TRANSACTION', 'Xendit returned a transaction missing required reconciliation fields');
        }
        let amount;
        try {
          amount = fromCents(toCents(String(item.amount)));
        } catch {
          throw new AppError(502, 'XENDIT_INVALID_TRANSACTION', 'Xendit returned a transaction with an invalid amount');
        }
        let status = 'unmatched';
        let note = 'No matching POS sale/reference';
        const duplicateProviderTransaction = previouslyImportedIds.has(item.id) ||
          seenProviderTransactionIds.has(item.id);
        seenProviderTransactionIds.add(item.id);
        if (duplicateProviderTransaction) {
          note = 'Xendit transaction was already imported; review the duplicate sync';
        } else if (referenceMismatch) {
          note = 'Xendit sale and invoice references point to different POS sales';
        } else if (sale && saleMatchCounts.get(sale.id) > 1) {
          note = 'Multiple Xendit transactions map to this POS sale; review the captures manually';
        } else if (sale && item.currency !== 'IDR') {
          note = `Currency mismatch: Xendit returned ${item.currency}`;
        } else if (sale && sale.status !== 'done') {
          note = `Sale status is ${sale.status}; provider report does not change payment status`;
        } else if (sale && toCents(String(sale.total)) !== toCents(amount)) {
          status = 'amount_mismatch';
          note = `Sale total ${sale.total} differs from Xendit amount ${amount}`;
        } else if (sale) {
          status = 'matched';
          matchedCount += 1;
          note = `Xendit transaction ${item.status}; settlement to Xendit balance ${item.settlement_status ?? 'unknown'}. Bank payout is not verified.`;
        }
        const channel = typeof item.channel_code === 'string'
          ? item.channel_code
          : typeof item.channel_category === 'string' ? item.channel_category : 'Xendit';
        rows.push({
          id: randomUUID(),
          rowNumber: index + 1,
          externalReference: reference.slice(0, 160),
          paymentMethod: channel.slice(0, 30),
          amount,
          paidAt: item.created && !Number.isNaN(Date.parse(item.created)) ? new Date(item.created) : null,
          saleId: sale?.id ?? null,
          status,
          note: note.slice(0, 300),
          providerTransactionId: item.id.slice(0, 160),
          providerStatus: String(item.status ?? 'unknown').slice(0, 30),
          providerSettlementStatus: typeof item.settlement_status === 'string'
            ? item.settlement_status.slice(0, 30)
            : null
        });
      }

      const sourceName = `Xendit API ${from} - ${to}`;
      const persist = () => db.transaction(async (transaction) => {
        const concurrent = await models.PaymentSettlementImport.findOne({
          where: { providerSyncKey: idempotencyKey },
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (concurrent) return checkExistingHash(concurrent);
        const imported = await models.PaymentSettlementImport.create({
          id: randomUUID(),
          sourceName,
          providerSyncKey: idempotencyKey,
          providerSyncHash: requestHash,
          importedBy: actorId,
          importedAt: new Date(),
          rowCount: rows.length,
          matchedCount,
          unmatchedCount: rows.length - matchedCount
        }, { transaction });
        await models.PaymentSettlementRow.bulkCreate(rows.map((row) => ({
          ...row,
          importId: imported.id
        })), { transaction });
        return plain(await models.PaymentSettlementImport.findByPk(imported.id, {
          include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
          transaction
        }));
      });
      try {
        return await persist();
      } catch (error) {
        if (!(error instanceof UniqueConstraintError)) throw error;
        const concurrent = await findExistingImport();
        if (!concurrent) throw error;
        return checkExistingHash(concurrent);
      }
    },

    async listSettlementImports() {
      const imports = await models.PaymentSettlementImport.findAll({
        include: [{ model: models.PaymentSettlementRow, as: 'rows' }],
        order: [['importedAt', 'DESC']],
        limit: 100
      });
      return imports.map(plain);
    },

    async getAnalytics({ from, to, warehouseId, cashierId }) {
      const endExclusive = new Date(`${to}T00:00:00.000Z`);
      endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
      const start = `${from}T00:00:00.000Z`;
      const end = endExclusive.toISOString();
      const replacements = {
        start,
        end,
        warehouseId: warehouseId ?? null,
        cashierId: cashierId ?? null
      };
      const rows = await db.query(
        `SELECT status, payment_method AS "paymentMethod", channel,
                COUNT(*)::integer AS transactions,
                COALESCE(SUM(total), 0)::numeric(14,2) AS total,
                COALESCE(SUM(total - gift_card_amount - store_credit_amount), 0)::numeric(14,2) AS "externalTender",
                COALESCE(SUM(gift_card_amount), 0)::numeric(14,2) AS "giftCardTender",
                COALESCE(SUM(store_credit_amount), 0)::numeric(14,2) AS "storeCreditTender"
         FROM sales
         WHERE created_at >= :start AND created_at < :end
           AND (:warehouseId::uuid IS NULL OR warehouse_id = :warehouseId)
           AND (:cashierId::uuid IS NULL OR user_id = :cashierId)
         GROUP BY status, payment_method, channel`,
        { replacements, type: QueryTypes.SELECT }
      );
      const itemRows = await db.query(
        `SELECT si.product_name AS "productName", si.sku,
                SUM(si.quantity)::integer AS quantity,
                SUM(si.line_total)::numeric(14,2) AS revenue
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
           AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
           AND (:cashierId::uuid IS NULL OR s.user_id = :cashierId)
         GROUP BY si.product_name, si.sku
         ORDER BY SUM(si.quantity) DESC, SUM(si.line_total) DESC LIMIT 10`,
        { replacements, type: QueryTypes.SELECT }
      );
      const [bundleRows, cancellationRows] = await Promise.all([
        db.query(
          `SELECT left_item.product_name AS "firstProductName", left_item.sku AS "firstSku",
                  right_item.product_name AS "secondProductName", right_item.sku AS "secondSku",
                  COUNT(DISTINCT s.id)::integer AS "basketCount",
                  SUM(LEAST(left_item.quantity, right_item.quantity))::integer AS "pairedUnits"
           FROM sales s
           JOIN sale_items left_item ON left_item.sale_id = s.id AND left_item.product_id IS NOT NULL
           JOIN sale_items right_item ON right_item.sale_id = s.id
             AND right_item.product_id IS NOT NULL AND left_item.product_id < right_item.product_id
           WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
             AND (:cashierId::uuid IS NULL OR s.user_id = :cashierId)
           GROUP BY left_item.product_id, left_item.product_name, left_item.sku,
                    right_item.product_id, right_item.product_name, right_item.sku
           ORDER BY COUNT(DISTINCT s.id) DESC, "pairedUnits" DESC LIMIT 20`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT EXTRACT(ISODOW FROM request.decision_at)::integer AS "dayOfWeek",
                  EXTRACT(HOUR FROM request.decision_at)::integer AS hour,
                  COUNT(*)::integer AS transactions,
                  COALESCE(SUM(s.total), 0)::numeric(14,2) AS "voidedValue"
           FROM sale_void_requests request
           JOIN sales s ON s.id = request.sale_id
           WHERE request.status = 'approved' AND request.decision_at >= :start AND request.decision_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
             AND (:cashierId::uuid IS NULL OR request.requested_by = :cashierId)
           GROUP BY EXTRACT(ISODOW FROM request.decision_at), EXTRACT(HOUR FROM request.decision_at)
           ORDER BY transactions DESC, "voidedValue" DESC LIMIT 20`,
          { replacements, type: QueryTypes.SELECT }
        )
      ]);
      const result = {
        transactions: 0,
        grossSales: 0,
        completed: 0,
        pending: 0,
        failed: 0,
        paymentMethods: {},
        channels: {},
        topProducts: itemRows,
        frequentlyBoughtTogether: bundleRows,
        cancellationTimePatterns: cancellationRows,
        metricDefinitions: [
          { key: 'grossSales', label: 'Penjualan kotor', definition: 'Jumlah total transaksi berstatus selesai dalam rentang waktu yang dipilih.', source: 'sales.total; status=done' },
          { key: 'transactions', label: 'Transaksi selesai', definition: 'Jumlah transaksi yang berhasil diselesaikan.', source: 'sales; status=done' },
          { key: 'averageSale', label: 'Rata-rata transaksi', definition: 'Penjualan kotor dibagi jumlah transaksi selesai.', source: 'grossSales / transactions' },
          { key: 'pending', label: 'Menunggu pembayaran', definition: 'Jumlah transaksi yang masih menunggu pembayaran.', source: 'sales; status=waiting' },
          { key: 'failed', label: 'Transaksi gagal', definition: 'Jumlah transaksi gagal pada rentang waktu terpilih.', source: 'sales; status=failed' }
        ]
      };
      for (const row of rows) {
        const count = Number(row.transactions);
        const total = Number(row.total);
        if (row.status === 'done') {
          result.completed += count;
          result.transactions += count;
          result.grossSales += total;
          const externalTender = Number(row.externalTender ?? row.total);
          const giftCardTender = Number(row.giftCardTender ?? 0);
          const storeCreditTender = Number(row.storeCreditTender ?? 0);
          if (externalTender > 0) {
            result.paymentMethods[row.paymentMethod] = (result.paymentMethods[row.paymentMethod] ?? 0) + externalTender;
          }
          if (giftCardTender > 0) {
            result.paymentMethods['gift card'] = (result.paymentMethods['gift card'] ?? 0) + giftCardTender;
          }
          if (storeCreditTender > 0) {
            result.paymentMethods['store credit'] = (result.paymentMethods['store credit'] ?? 0) + storeCreditTender;
          }
          result.channels[row.channel] = (result.channels[row.channel] ?? 0) + total;
        } else if (row.status === 'waiting') result.pending += count;
        else if (row.status === 'failed') result.failed += count;
      }
      result.averageSale = result.transactions ? result.grossSales / result.transactions : 0;
      return result;
    },

    async getProfitabilityAnalytics({ from, to, warehouseId }) {
      const endExclusive = new Date(`${to}T00:00:00.000Z`);
      endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
      const replacements = {
        start: `${from}T00:00:00.000Z`,
        end: endExclusive.toISOString(),
        warehouseId: warehouseId ?? null
      };
      const [categoryRows, productRows, promotionRows, returnRows, exchangeRows, reconciliationRows] = await Promise.all([
        db.query(
          `SELECT COALESCE(b.name, 'Unassigned') AS branch_name,
                  COALESCE(p.category, 'Uncategorized') AS category,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END)::numeric(14,2) AS net_revenue,
                  SUM(si.cost_price * si.quantity)::numeric(14,2) AS cost_of_goods,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END
                    - si.cost_price * si.quantity)::numeric(14,2) AS gross_profit,
                  SUM(si.quantity)::integer AS units_sold
           FROM sale_items si
           INNER JOIN sales s ON s.id = si.sale_id
           LEFT JOIN products p ON p.id = si.product_id
           LEFT JOIN inventory_warehouses iw ON iw.id = s.warehouse_id
           LEFT JOIN store_branches b ON b.id = iw.branch_id
           WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
           GROUP BY COALESCE(b.name, 'Unassigned'), COALESCE(p.category, 'Uncategorized')
           ORDER BY SUM(si.line_total - si.cost_price * si.quantity) DESC`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT COALESCE(b.name, 'Unassigned') AS branch_name,
                  si.product_name, si.sku,
                  SUM(si.quantity)::integer AS units_sold,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END)::numeric(14,2) AS net_revenue,
                  SUM(si.cost_price * si.quantity)::numeric(14,2) AS cost_of_goods,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END
                    - si.cost_price * si.quantity)::numeric(14,2) AS gross_profit
           FROM sale_items si
           INNER JOIN sales s ON s.id = si.sale_id
           LEFT JOIN inventory_warehouses iw ON iw.id = s.warehouse_id
           LEFT JOIN store_branches b ON b.id = iw.branch_id
           WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
           GROUP BY COALESCE(b.name, 'Unassigned'), si.product_name, si.sku
           ORDER BY SUM(si.line_total - si.cost_price * si.quantity) DESC
           LIMIT 100`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT COALESCE(b.name, 'Unassigned') AS branch_name,
                  COALESCE(pr.name, 'No promotion') AS promotion_name,
                  COUNT(DISTINCT s.id)::integer AS transactions,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END)::numeric(14,2) AS gross_revenue,
                  SUM(si.cost_price * si.quantity)::numeric(14,2) AS cost_of_goods,
                  SUM(si.line_total - CASE WHEN s.subtotal > 0
                    THEN s.discount_amount * si.line_total / s.subtotal ELSE 0 END
                    - si.cost_price * si.quantity)::numeric(14,2) AS gross_profit
           FROM sales s
           INNER JOIN sale_items si ON si.sale_id = s.id
           LEFT JOIN pos_promotions pr ON pr.id = COALESCE(si.promotion_id, s.promotion_id)
           LEFT JOIN inventory_warehouses iw ON iw.id = s.warehouse_id
           LEFT JOIN store_branches b ON b.id = iw.branch_id
           WHERE s.status = 'done' AND s.created_at >= :start AND s.created_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
           GROUP BY COALESCE(b.name, 'Unassigned'), COALESCE(pr.name, 'No promotion')
           ORDER BY SUM(si.line_total - si.cost_price * si.quantity) DESC`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT COALESCE(b.name, 'Unassigned') AS branch_name,
                  sr.reason, COALESCE(p.category, 'Uncategorized') AS category,
                  COUNT(DISTINCT sr.id)::integer AS returns,
                  SUM(srl.revenue_amount)::numeric(14,2) AS revenue_reversed,
                  SUM(srl.cost_amount)::numeric(14,2) AS cost_returned,
                  SUM(CASE WHEN srl.restocked THEN srl.cost_amount ELSE 0 END)::numeric(14,2) AS restocked_cost
           FROM sale_returns sr
           INNER JOIN sales s ON s.id = sr.sale_id
           INNER JOIN sale_return_lines srl ON srl.return_id = sr.id
           INNER JOIN sale_items si ON si.id = srl.sale_item_id
           LEFT JOIN products p ON p.id = si.product_id
           LEFT JOIN inventory_warehouses iw ON iw.id = s.warehouse_id
           LEFT JOIN store_branches b ON b.id = iw.branch_id
           WHERE sr.created_at >= :start AND sr.created_at < :end
             AND (:warehouseId::uuid IS NULL OR s.warehouse_id = :warehouseId)
           GROUP BY COALESCE(b.name, 'Unassigned'), sr.reason, COALESCE(p.category, 'Uncategorized')
           ORDER BY SUM(srl.revenue_amount) DESC`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `WITH exchange_legs AS (
             SELECT se.id AS exchange_id, COALESCE(p.category, 'Uncategorized') AS category,
                    SUM(srl.revenue_amount) AS returned_revenue,
                    SUM(srl.cost_amount) AS returned_cost,
                    0::numeric AS replacement_revenue,
                    0::numeric AS replacement_cost
             FROM sale_exchanges se
             INNER JOIN sales source_sale ON source_sale.id = se.source_sale_id
             INNER JOIN sale_returns sr ON sr.id = se.sale_return_id
             INNER JOIN sale_return_lines srl ON srl.return_id = sr.id
             INNER JOIN sale_items source_item ON source_item.id = srl.sale_item_id
             LEFT JOIN products p ON p.id = source_item.product_id
             WHERE se.created_at >= :start AND se.created_at < :end
               AND (:warehouseId::uuid IS NULL OR source_sale.warehouse_id = :warehouseId)
             GROUP BY se.id, COALESCE(p.category, 'Uncategorized')
             UNION ALL
             SELECT se.id, COALESCE(p.category, 'Uncategorized'),
                    0::numeric, 0::numeric,
                    SUM(replacement_item.line_total),
                    SUM(replacement_item.cost_price * replacement_item.quantity)
             FROM sale_exchanges se
             INNER JOIN sales source_sale ON source_sale.id = se.source_sale_id
             INNER JOIN sale_items replacement_item ON replacement_item.sale_id = se.replacement_sale_id
             LEFT JOIN products p ON p.id = replacement_item.product_id
             WHERE se.created_at >= :start AND se.created_at < :end
               AND (:warehouseId::uuid IS NULL OR source_sale.warehouse_id = :warehouseId)
             GROUP BY se.id, COALESCE(p.category, 'Uncategorized')
           )
           SELECT category, COUNT(DISTINCT exchange_id)::integer AS exchanges,
                  SUM(returned_revenue)::numeric(14,2) AS returned_revenue,
                  SUM(returned_cost)::numeric(14,2) AS returned_cost,
                  SUM(replacement_revenue)::numeric(14,2) AS replacement_revenue,
                  SUM(replacement_cost)::numeric(14,2) AS replacement_cost
           FROM exchange_legs
           GROUP BY category
           ORDER BY SUM(returned_revenue + replacement_revenue) DESC`,
          { replacements, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT cs.id AS shift_id, cs.user_id, cs.warehouse_id, cs.opened_at, cs.closed_at,
                  COUNT(s.id)::integer AS completed_sales,
                  COALESCE(SUM(s.total), 0)::numeric(14,2) AS sales_total,
                  COUNT(s.id) FILTER (WHERE j.id IS NULL)::integer AS missing_journals,
                  COUNT(s.id) FILTER (WHERE j.id IS NOT NULL AND COALESCE(jt.debits, 0) <> COALESCE(jt.credits, 0))::integer AS unbalanced_journals
           FROM cashier_shifts cs
           LEFT JOIN sales s ON s.cashier_shift_id = cs.id AND s.status = 'done'
           LEFT JOIN accounting_journals j ON j.source_type = 'pos_sale' AND j.source_id = s.id
           LEFT JOIN LATERAL (
             SELECT SUM(jl.debit) AS debits, SUM(jl.credit) AS credits
             FROM accounting_journal_lines jl WHERE jl.journal_id = j.id
           ) jt ON true
           WHERE cs.closed_at >= :start AND cs.closed_at < :end
             AND (:warehouseId::uuid IS NULL OR cs.warehouse_id = :warehouseId)
           GROUP BY cs.id
           ORDER BY cs.closed_at DESC`,
          { replacements, type: QueryTypes.SELECT }
        )
      ]);
      return {
        grossMarginByCategory: categoryRows.map((row) => ({
          branchName: row.branch_name,
          category: row.category,
          netRevenue: Number(row.net_revenue ?? 0),
          costOfGoods: Number(row.cost_of_goods ?? 0),
          grossProfit: Number(row.gross_profit ?? 0),
          unitsSold: Number(row.units_sold ?? 0)
        })),
        grossMarginByProduct: productRows.map((row) => ({
          branchName: row.branch_name,
          productName: row.product_name,
          sku: row.sku,
          unitsSold: Number(row.units_sold ?? 0),
          netRevenue: Number(row.net_revenue ?? 0),
          costOfGoods: Number(row.cost_of_goods ?? 0),
          grossProfit: Number(row.gross_profit ?? 0)
        })),
        promotionPerformance: promotionRows.map((row) => ({
          branchName: row.branch_name,
          promotionName: row.promotion_name,
          transactions: Number(row.transactions ?? 0),
          grossRevenue: Number(row.gross_revenue ?? 0),
          costOfGoods: Number(row.cost_of_goods ?? 0),
          grossProfit: Number(row.gross_profit ?? 0)
        })),
        returnsByReason: returnRows.map((row) => ({
          branchName: row.branch_name,
          reason: row.reason,
          category: row.category,
          returns: Number(row.returns ?? 0),
          revenueReversed: Number(row.revenue_reversed ?? 0),
          costReturned: Number(row.cost_returned ?? 0),
          restockedCost: Number(row.restocked_cost ?? 0)
        })),
        exchangePerformance: exchangeRows.map((row) => ({
          category: row.category,
          exchanges: Number(row.exchanges ?? 0),
          returnedRevenue: Number(row.returned_revenue ?? 0),
          returnedCost: Number(row.returned_cost ?? 0),
          replacementRevenue: Number(row.replacement_revenue ?? 0),
          replacementCost: Number(row.replacement_cost ?? 0)
        })),
        shiftJournalReconciliation: reconciliationRows.map((row) => ({
          shiftId: row.shift_id,
          userId: row.user_id,
          warehouseId: row.warehouse_id,
          openedAt: row.opened_at,
          closedAt: row.closed_at,
          completedSales: Number(row.completed_sales ?? 0),
          salesTotal: Number(row.sales_total ?? 0),
          missingJournals: Number(row.missing_journals ?? 0),
          unbalancedJournals: Number(row.unbalanced_journals ?? 0)
        }))
      };
    }
  };
}
