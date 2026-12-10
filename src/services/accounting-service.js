import { Op, QueryTypes } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import {
  AccountingAccount,
  AccountingAssetDepreciation,
  AccountingAssetSchedule,
  AccountingJournal,
  AccountingJournalLine,
  AccountingOpenItem,
  AccountingOpenItemPayment,
  AccountingReceivableFollowUp,
  AccountingPeriod,
  AccountingPeriodEvent,
  AccountingSetting,
  Customer,
  Equipment,
  Product,
  RawMaterial,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { assertCustomerCreditAvailable } from './customer-credit-service.js';
import { storeOperationsService } from './store-operations-service.js';

const DEFAULT_MAPPINGS = {
  salesRevenue: '4000',
  inventory: '1200',
  cogs: '5000',
  taxPayable: '2100',
  receivables: '1100',
  payables: '2000',
  operatingExpense: '6000',
  inventoryLossExpense: '6000',
  fixedAssets: '1500',
  depreciationExpense: '6100',
  accumulatedDepreciation: '1590',
  retainedEarnings: '3100',
  giftCardsLiability: '2200',
  customerStoreCreditLiability: '2210',
  staffTipsLiability: '2220',
  taxRate: '0',
  paymentMethods: { cash: '1000', bank_transfer: '1010', card: '1010', qris: '1010', edc: '1010' }
};

const toCents = (amount) => Math.round(Number(amount) * 100);
const fromCents = (amount) => (amount / 100).toFixed(2);
const amountForQuantity = (unitCost, quantity) => Math.round(toCents(unitCost) * Number(quantity));
const rangeWhere = (from, to) => ({ [Op.gte]: from, [Op.lte]: to });
const monthStart = (date) => `${date.slice(0, 7)}-01`;

function nextMonth(date) {
  const [year, month] = date.slice(0, 7).split('-').map(Number);
  return month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function toPlain(value) {
  return value?.get ? value.get({ plain: true }) : value;
}

function mapEntry(entry) {
  const row = toPlain(entry);
  return {
    id: row.id,
    entryDate: row.entryDate,
    description: row.description,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    branchId: row.branchId ?? null,
    currencyCode: row.currencyCode ?? 'IDR',
    exchangeRate: row.exchangeRate ?? '1.00000000',
    createdAt: row.createdAt,
    lines: (row.lines ?? []).map((line) => ({
      id: line.id,
      accountId: line.accountId,
      accountCode: line.account?.code,
      accountName: line.account?.name,
      description: line.description,
      debit: line.debit,
      credit: line.credit,
      currencyDebit: line.currencyDebit ?? line.debit,
      currencyCredit: line.currencyCredit ?? line.credit,
      revaluationCurrency: line.revaluationCurrency ?? null
    }))
  };
}

function mapOpenItem(item, asOf = new Date().toISOString().slice(0, 10)) {
  const row = item.get({ plain: true });
  const daysPastDue = row.dueDate && row.status !== 'paid'
    ? Math.max(0, Math.floor(
        (Date.parse(`${asOf}T00:00:00.000Z`) - Date.parse(`${row.dueDate}T00:00:00.000Z`)) / 86400000
      ))
    : 0;
  const agingBucket = row.status === 'paid' ? 'paid'
    : daysPastDue === 0 ? 'current'
      : daysPastDue <= 30 ? '1-30'
        : daysPastDue <= 60 ? '31-60'
          : daysPastDue <= 90 ? '61-90' : '90+';
  return {
    id: row.id,
    kind: row.kind,
    customerId: row.customerId,
    customerName: row.customer?.name ?? null,
    vendorId: row.vendorId,
    vendorName: row.vendor?.name ?? null,
    reference: row.reference,
    description: row.description,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    total: row.total,
    settledAmount: row.settledAmount,
    outstandingAmount: fromCents(toCents(row.total) - toCents(row.settledAmount)),
    status: row.status,
    daysPastDue,
    agingBucket,
    payments: (row.payments ?? []).map((payment) => ({
      id: payment.id,
      paidAt: payment.paidAt,
      amount: payment.amount,
      paymentMethod: payment.paymentMethod
    })),
    followUps: (row.followUps ?? []).map((followUp) => ({
      id: followUp.id,
      contactMethod: followUp.contactMethod,
      note: followUp.note,
      contactedAt: followUp.contactedAt,
      nextFollowUpAt: followUp.nextFollowUpAt,
      reminderNotifiedAt: followUp.reminderNotifiedAt,
      createdBy: followUp.createdBy
    }))
  };
}

export function createAccountingService({
  db = sequelize,
  storeOperations = storeOperationsService,
  cashFlowModels = { AccountingAccount, AccountingOpenItem, AccountingSetting }
} = {}) {
  async function getMappings(transaction) {
    const row = await cashFlowModels.AccountingSetting.findByPk('default', { transaction });
    return {
      ...DEFAULT_MAPPINGS,
      ...(row?.mappings ?? {}),
      functionalCurrency: row?.functionalCurrency ?? row?.functional_currency ?? 'IDR',
      paymentMethods: {
      ...DEFAULT_MAPPINGS.paymentMethods,
      ...(row?.mappings?.paymentMethods ?? {})
      }
    };
  }

  async function ensureOpenPeriod(entryDate, transaction) {
    const closed = await AccountingPeriod.findOne({
      where: {
        status: 'closed',
        startDate: { [Op.lte]: entryDate },
        endDate: { [Op.gte]: entryDate }
      },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
    if (closed) {
      throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Tanggal jurnal berada pada periode yang sudah ditutup');
    }
  }

  function resolveJournalBranchId(requestedBranchId, branchIds) {
    const branchId = requestedBranchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : null);
    if (Array.isArray(branchIds) && !branchId) {
      throw new AppError(400, 'JOURNAL_BRANCH_REQUIRED', 'Pilih cabang untuk jurnal operasional');
    }
    if (branchId && Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
      throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
    }
    return branchId;
  }

  async function inferJournalBranchId(sourceType, sourceId, transaction) {
    if (!sourceType || !sourceId) return null;
    const sourceQueries = {
      pos_sale: `SELECT w.branch_id AS "branchId" FROM sales s JOIN inventory_warehouses w ON w.id = s.warehouse_id WHERE s.id = :sourceId`,
      pos_sale_return: `SELECT w.branch_id AS "branchId" FROM sale_returns r JOIN sales s ON s.id = r.sale_id JOIN inventory_warehouses w ON w.id = s.warehouse_id WHERE r.id = :sourceId`,
      po_receipt: `SELECT w.branch_id AS "branchId" FROM purchase_order_receipts r JOIN purchase_orders po ON po.id = r.purchase_order_id JOIN inventory_warehouses w ON w.id = po.warehouse_id WHERE r.id = :sourceId`,
      inventory_loss: `SELECT w.branch_id AS "branchId" FROM inventory_losses x JOIN inventory_locations l ON l.id = x.location_id JOIN inventory_warehouses w ON w.id = l.warehouse_id WHERE x.id = :sourceId`,
      fixed_asset_acquisition: `SELECT branch_id AS "branchId" FROM equipment WHERE id = :sourceId`,
      asset_depreciation: `SELECT e.branch_id AS "branchId" FROM accounting_asset_depreciations d JOIN accounting_asset_schedules s ON s.id = d.schedule_id JOIN equipment e ON e.id = s.equipment_id WHERE d.id = :sourceId`
    };
    const query = sourceQueries[sourceType];
    if (!query) return null;
    const [row] = await db.query(query, { replacements: { sourceId }, type: QueryTypes.SELECT, transaction });
    return row?.branchId ?? null;
  }

  async function createEntry({
    entryDate,
    description,
    sourceType = null,
    sourceId = null,
    branchId = null,
    createdBy = null,
    currencyCode,
    exchangeRate,
    lines
  }, transaction) {
    await ensureOpenPeriod(entryDate, transaction);
    const journalBranchId = branchId ?? await inferJournalBranchId(sourceType, sourceId, transaction);
    const functionalCurrency = (await getMappings(transaction)).functionalCurrency;
    const normalizedCurrency = String(currencyCode ?? functionalCurrency).toUpperCase();
    let resolvedRate = exchangeRate;
    if (normalizedCurrency !== functionalCurrency && resolvedRate === undefined) {
      const [rateRow] = await db.query(
        `SELECT functional_units_per_unit AS rate FROM accounting_fx_rates
         WHERE currency_code = :currencyCode AND effective_date <= :entryDate
         ORDER BY effective_date DESC LIMIT 1`,
        { replacements: { currencyCode: normalizedCurrency, entryDate }, type: QueryTypes.SELECT, transaction }
      );
      if (!rateRow) {
        throw new AppError(409, 'FX_RATE_MISSING', `Kurs ${normalizedCurrency} belum tersedia pada atau sebelum ${entryDate}`);
      }
      resolvedRate = rateRow.rate;
    }
    const rate = Number(resolvedRate ?? 1);
    if (!/^[A-Z]{3}$/.test(normalizedCurrency) || !Number.isFinite(rate) || rate <= 0 ||
        (normalizedCurrency === functionalCurrency && rate !== 1)) {
      throw new AppError(400, 'INVALID_EXCHANGE_RATE', 'Mata uang atau kurs jurnal tidak valid');
    }
    const accountIds = [...new Set(lines.map((line) => line.accountId))];
    const accounts = await AccountingAccount.findAll({
      where: { id: { [Op.in]: accountIds }, active: true },
      transaction
    });
    if (accounts.length !== accountIds.length) {
      throw new AppError(400, 'INVALID_ACCOUNT', 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
    }

    let debitTotal = 0;
    let creditTotal = 0;
    for (const line of lines) {
      const currencyDebit = toCents(line.debit);
      const currencyCredit = toCents(line.credit);
      const debit = line.baseDebit === undefined
        ? Math.round(currencyDebit * rate)
        : toCents(line.baseDebit);
      const credit = line.baseCredit === undefined
        ? Math.round(currencyCredit * rate)
        : toCents(line.baseCredit);
      if ((debit > 0) === (credit > 0) ||
          (line.baseDebit !== undefined && currencyDebit !== 0) ||
          (line.baseCredit !== undefined && currencyCredit !== 0)) {
        throw new AppError(400, 'INVALID_JOURNAL_LINE', 'Setiap baris harus memiliki debit atau kredit, bukan keduanya');
      }
      debitTotal += debit;
      creditTotal += credit;
    }
    if (debitTotal !== creditTotal) {
      throw new AppError(400, 'UNBALANCED_JOURNAL', 'Total debit dan kredit jurnal harus sama');
    }

    const journal = await AccountingJournal.create({
      entryDate,
      description,
      sourceType,
      sourceId,
      branchId: journalBranchId,
      currencyCode: normalizedCurrency,
      exchangeRate: rate.toFixed(8),
      createdBy
    }, { transaction });
    await AccountingJournalLine.bulkCreate(lines.map((line) => ({
      journalId: journal.id,
      accountId: line.accountId,
      description: line.description ?? null,
      debit: fromCents(line.baseDebit === undefined
        ? Math.round(toCents(line.debit) * rate)
        : toCents(line.baseDebit)),
      credit: fromCents(line.baseCredit === undefined
        ? Math.round(toCents(line.credit) * rate)
        : toCents(line.baseCredit)),
      currencyDebit: fromCents(toCents(line.debit)),
      currencyCredit: fromCents(toCents(line.credit)),
      revaluationCurrency: line.revaluationCurrency ?? null
    })), { transaction });
    return journal.id;
  }

  async function findActiveAccountByCode(code, transaction) {
    const account = await AccountingAccount.findOne({ where: { code, active: true }, transaction });
    if (!account) throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', `Akun ${code} tidak tersedia atau tidak aktif`);
    return account;
  }

  async function findJournal(id, transaction) {
    const entry = await AccountingJournal.findByPk(id, {
      transaction,
      include: [{
        model: AccountingJournalLine,
        as: 'lines',
        include: [{ model: AccountingAccount, as: 'account' }]
      }]
    });
    return mapEntry(entry);
  }

  async function reportEntries({ from, to, cumulative = false }) {
    const where = cumulative
      ? { entryDate: { [Op.lte]: to } }
      : { entryDate: rangeWhere(from, to) };
    return AccountingJournal.findAll({
      where,
      include: [{
        model: AccountingJournalLine,
        as: 'lines',
        include: [{ model: AccountingAccount, as: 'account' }]
      }],
      order: [['entryDate', 'ASC'], ['createdAt', 'ASC']]
    });
  }

  function summarize(entries) {
    const rows = new Map();
    for (const entry of entries) {
      for (const line of entry.lines ?? []) {
        const account = line.account;
        if (!account) continue;
        const row = rows.get(account.id) ?? {
          accountId: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          normalBalance: account.normalBalance,
          debit: 0,
          credit: 0
        };
        row.debit += toCents(line.debit);
        row.credit += toCents(line.credit);
        rows.set(account.id, row);
      }
    }
    return [...rows.values()].map((row) => ({
      ...row,
      debit: fromCents(row.debit),
      credit: fromCents(row.credit),
      balance: fromCents(row.normalBalance === 'debit' ? row.debit - row.credit : row.credit - row.debit)
    }));
  }

  const accountingService = {
    async listAccounts() {
      return AccountingAccount.findAll({ order: [['code', 'ASC']] });
    },

    async createAccount(input) {
      return AccountingAccount.create(input);
    },

    async updateAccount(id, input) {
      return db.transaction(async (transaction) => {
        const account = await AccountingAccount.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!account) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Akun tidak ditemukan');
        if (input.active === false && account.active) {
          const [lineCount, mappings] = await Promise.all([
            AccountingJournalLine.count({ where: { accountId: id }, transaction }),
            getMappings(transaction)
          ]);
          const codes = Object.entries(mappings).flatMap(([key, value]) =>
            key === 'paymentMethods' ? Object.values(value) : [value]
          );
          if (lineCount || codes.includes(account.code)) {
            throw new AppError(409, 'ACCOUNT_IN_USE', 'Akun yang sudah dipakai jurnal atau pemetaan tidak dapat dinonaktifkan');
          }
        }
        await account.update(input, { transaction });
        return account;
      });
    },

    async listJournals({ from, to }, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const entries = await AccountingJournal.findAll({
        where: {
          entryDate: rangeWhere(from, to),
          ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
        },
        include: [{
          model: AccountingJournalLine,
          as: 'lines',
          include: [{ model: AccountingAccount, as: 'account' }]
        }],
        order: [['entryDate', 'DESC'], ['createdAt', 'DESC']]
      });
      return entries.map(mapEntry);
    },

    async createJournal(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return db.transaction(async (transaction) => {
        const id = await createEntry({ ...input, branchId, createdBy: userId }, transaction);
        const entry = await AccountingJournal.findByPk(id, {
          transaction,
          include: [{
            model: AccountingJournalLine,
            as: 'lines',
            include: [{ model: AccountingAccount, as: 'account' }]
          }]
        });
        return mapEntry(entry);
      });
    },

    async listUnpostedJournalDrafts(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const branchClause = Array.isArray(branchIds) ? 'AND d.branch_id IN (:branchIds)' : '';
      const drafts = await db.query(
        `SELECT d.id, d.branch_id AS "branchId", d.entry_date AS "entryDate", d.description,
                d.currency_code AS "currencyCode", d.exchange_rate AS "exchangeRate",
                d.created_by AS "createdBy", d.created_at AS "createdAt"
         FROM accounting_journal_drafts d
         WHERE d.status = 'draft' ${branchClause}
         ORDER BY d.entry_date DESC, d.created_at DESC`,
        { replacements: Array.isArray(branchIds) ? { branchIds } : {}, type: QueryTypes.SELECT }
      );
      if (!drafts.length) return [];
      const lines = await db.query(
        `SELECT l.draft_id AS "draftId", l.id, l.account_id AS "accountId", a.code AS "accountCode",
                a.name AS "accountName", l.description, l.debit, l.credit
         FROM accounting_journal_draft_lines l
         JOIN accounting_accounts a ON a.id = l.account_id
         WHERE l.draft_id IN (:draftIds)
         ORDER BY l.position`,
        { replacements: { draftIds: drafts.map((draft) => draft.id) }, type: QueryTypes.SELECT }
      );
      const linesByDraft = new Map();
      for (const line of lines) {
        const group = linesByDraft.get(line.draftId) ?? [];
        group.push(line);
        linesByDraft.set(line.draftId, group);
      }
      return drafts.map((draft) => ({ ...draft, status: 'draft', lines: linesByDraft.get(draft.id) ?? [] }));
    },

    async createJournalDraft(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      const debitTotal = input.lines.reduce((sum, line) => sum + toCents(line.debit), 0);
      const creditTotal = input.lines.reduce((sum, line) => sum + toCents(line.credit), 0);
      if (!debitTotal || debitTotal !== creditTotal || input.lines.some((line) =>
        (toCents(line.debit) > 0) === (toCents(line.credit) > 0))) {
        throw new AppError(400, 'UNBALANCED_JOURNAL', 'Draft jurnal harus memiliki baris debit/kredit yang seimbang');
      }
      return db.transaction(async (transaction) => {
        const accountIds = [...new Set(input.lines.map((line) => line.accountId))];
        const accounts = await AccountingAccount.findAll({
          where: { id: { [Op.in]: accountIds }, active: true }, transaction
        });
        if (accounts.length !== accountIds.length) {
          throw new AppError(400, 'INVALID_ACCOUNT', 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
        }
        const [draft] = await db.query(
          `INSERT INTO accounting_journal_drafts
            (branch_id, entry_date, description, currency_code, exchange_rate, created_by)
           VALUES (:branchId, :entryDate, :description, :currencyCode, :exchangeRate, :createdBy)
           RETURNING id`,
          { replacements: {
            branchId, entryDate: input.entryDate, description: input.description,
            currencyCode: String(input.currencyCode ?? 'IDR').toUpperCase(),
            exchangeRate: input.exchangeRate ?? null, createdBy: userId
          }, type: QueryTypes.SELECT, transaction }
        );
        await db.query(
          `INSERT INTO accounting_journal_draft_lines(draft_id, account_id, description, debit, credit, position)
           SELECT :draftId, line.account_id, line.description, line.debit, line.credit, line.position
           FROM jsonb_to_recordset(CAST(:lines AS jsonb)) AS line(account_id uuid, description text, debit numeric, credit numeric, position integer)`,
          { replacements: { draftId: draft.id, lines: JSON.stringify(input.lines.map((line, position) => ({
            account_id: line.accountId, description: line.description ?? null,
            debit: line.debit, credit: line.credit, position
          }))) }, type: QueryTypes.INSERT, transaction }
        );
        return {
          id: draft.id, branchId, entryDate: input.entryDate, description: input.description,
          currencyCode: String(input.currencyCode ?? 'IDR').toUpperCase(),
          exchangeRate: input.exchangeRate ?? null, status: 'draft', createdBy: userId,
          lines: input.lines
        };
      });
    },

    async postJournalDraft(draftId, userId, branchIds = null) {
      return db.transaction(async (transaction) => {
        const [draft] = await db.query(
          `SELECT * FROM accounting_journal_drafts WHERE id = :draftId FOR UPDATE`,
          { replacements: { draftId }, type: QueryTypes.SELECT, transaction }
        );
        if (!draft || (Array.isArray(branchIds) && !branchIds.some((id) =>
          String(id).toLowerCase() === String(draft.branch_id ?? '').toLowerCase()))) {
          throw new AppError(404, 'JOURNAL_DRAFT_NOT_FOUND', 'Draft jurnal tidak ditemukan');
        }
        if (draft.status !== 'draft') throw new AppError(409, 'JOURNAL_DRAFT_ALREADY_POSTED', 'Draft jurnal sudah diposting');
        const lines = await db.query(
          `SELECT account_id AS "accountId", description, debit, credit
           FROM accounting_journal_draft_lines WHERE draft_id = :draftId ORDER BY position`,
          { replacements: { draftId }, type: QueryTypes.SELECT, transaction }
        );
        const journalId = await createEntry({
          entryDate: draft.entry_date,
          description: draft.description,
          sourceType: 'manual',
          branchId: draft.branch_id,
          createdBy: userId,
          currencyCode: draft.currency_code,
          exchangeRate: draft.exchange_rate === null ? undefined : Number(draft.exchange_rate),
          lines
        }, transaction);
        await db.query(
          `UPDATE accounting_journal_drafts
           SET status = 'posted', posted_journal_id = :journalId, posted_at = now()
           WHERE id = :draftId AND status = 'draft'`,
          { replacements: { journalId, draftId }, type: QueryTypes.UPDATE, transaction }
        );
        return findJournal(journalId, transaction);
      });
    },

    async getSettings() {
      return getMappings();
    },

    async listFxRates(currencyCode) {
      const functionalCurrency = (await getMappings()).functionalCurrency;
      return db.query(
        `SELECT id, currency_code AS "currencyCode", effective_date AS "effectiveDate",
                functional_units_per_unit AS "functionalUnitsPerUnit", source,
                recorded_by AS "recordedBy", created_at AS "createdAt"
         FROM accounting_fx_rates
         WHERE (:currencyCode IS NULL OR currency_code = :currencyCode)
         ORDER BY effective_date DESC, currency_code`,
        {
          replacements: { currencyCode: currencyCode ?? null },
          type: QueryTypes.SELECT
        }
      ).then((rates) => ({ functionalCurrency, data: rates }));
    },

    async saveFxRate(input, actorId) {
      const functionalCurrency = (await getMappings()).functionalCurrency;
      const currencyCode = String(input.currencyCode).toUpperCase();
      if (currencyCode === functionalCurrency) {
        throw new AppError(400, 'FX_RATE_NOT_REQUIRED', 'Kurs mata uang fungsional selalu 1');
      }
      const [rate] = await db.query(
        `INSERT INTO accounting_fx_rates
           (id, currency_code, effective_date, functional_units_per_unit, source, recorded_by)
         VALUES (:id, :currencyCode, :effectiveDate, :rate, :source, :actorId)
         ON CONFLICT (currency_code, effective_date) DO UPDATE SET
           functional_units_per_unit = EXCLUDED.functional_units_per_unit,
           source = EXCLUDED.source, recorded_by = EXCLUDED.recorded_by
         RETURNING id, currency_code AS "currencyCode", effective_date AS "effectiveDate",
                   functional_units_per_unit AS "functionalUnitsPerUnit", source,
                   recorded_by AS "recordedBy", created_at AS "createdAt"`,
        {
          replacements: {
            id: randomUUID(),
            currencyCode,
            effectiveDate: input.effectiveDate,
            rate: input.functionalUnitsPerUnit,
            source: input.source,
            actorId
          },
          type: QueryTypes.SELECT
        }
      );
      return rate;
    },

    async revalueForeignCurrency(input, actorId) {
      return db.transaction(async (transaction) => {
        await db.query(
          'SELECT pg_advisory_xact_lock(hashtext(:scope), hashtext(:asOf))',
          { replacements: { scope: 'accounting-fx-revaluation', asOf: input.asOf }, transaction }
        );
        const [existing] = await db.query(
          `SELECT id, as_of_date AS "asOf", journal_id AS "journalId",
                  exchange_rates AS "exchangeRates"
           FROM accounting_fx_revaluation_runs WHERE as_of_date = :asOf FOR UPDATE`,
          { replacements: { asOf: input.asOf }, type: QueryTypes.SELECT, transaction }
        );
        if (existing) {
          const mappings = await getMappings(transaction);
          const [count] = await db.query(
            `SELECT count(DISTINCT account_id)::integer AS total
             FROM accounting_journal_lines
             WHERE journal_id = :journalId AND revaluation_currency IS NOT NULL`,
            {
              replacements: { journalId: existing.journalId },
              type: QueryTypes.SELECT,
              transaction
            }
          );
          return {
            ...existing,
            functionalCurrency: mappings.functionalCurrency,
            adjustedAccounts: count?.total ?? 0,
            status: 'already_revalued'
          };
        }

        const mappings = await getMappings(transaction);
        const [accounts] = await Promise.all([
          AccountingAccount.findAll({
            where: {
              id: { [Op.in]: [input.gainAccountId, input.lossAccountId] },
              active: true
            },
            transaction
          })
        ]);
        const accountById = new Map(accounts.map((account) => [account.id, account]));
        if (accountById.size !== 2 ||
            accountById.get(input.gainAccountId)?.type !== 'revenue' ||
            accountById.get(input.lossAccountId)?.type !== 'expense') {
          throw new AppError(400, 'INVALID_FX_REVALUATION_ACCOUNTS', 'Pilih akun pendapatan selisih kurs dan beban selisih kurs yang aktif');
        }

        const exposures = await db.query(
          `SELECT l.account_id AS "accountId", a.code AS "accountCode", a.name AS "accountName",
                  COALESCE(l.revaluation_currency, j.currency_code) AS "currencyCode",
                  SUM(l.currency_debit - l.currency_credit)::numeric(18,2)::text AS "foreignBalance",
                  SUM(l.debit - l.credit)::numeric(18,2)::text AS "functionalBalance"
           FROM accounting_journal_lines l
           JOIN accounting_journals j ON j.id = l.journal_id
           JOIN accounting_accounts a ON a.id = l.account_id
           WHERE j.entry_date <= :asOf
             AND (j.currency_code <> :functionalCurrency OR l.revaluation_currency IS NOT NULL)
           GROUP BY l.account_id, a.code, a.name, COALESCE(l.revaluation_currency, j.currency_code)
           HAVING SUM(l.currency_debit - l.currency_credit) <> 0`,
          {
            replacements: { asOf: input.asOf, functionalCurrency: mappings.functionalCurrency },
            type: QueryTypes.SELECT,
            transaction
          }
        );
        if (!exposures.length) {
          throw new AppError(409, 'NO_FX_EXPOSURES', 'Tidak ada saldo mata uang asing untuk direvaluasi');
        }

        const ratesByCurrency = new Map();
        for (const currencyCode of [...new Set(exposures.map((row) => row.currencyCode))]) {
          const [rateRow] = await db.query(
            `SELECT functional_units_per_unit AS rate FROM accounting_fx_rates
             WHERE currency_code = :currencyCode AND effective_date <= :asOf
             ORDER BY effective_date DESC LIMIT 1`,
            { replacements: { currencyCode, asOf: input.asOf }, type: QueryTypes.SELECT, transaction }
          );
          if (!rateRow) {
            throw new AppError(409, 'FX_RATE_MISSING', `Kurs ${currencyCode} belum tersedia pada atau sebelum ${input.asOf}`);
          }
          ratesByCurrency.set(currencyCode, Number(rateRow.rate));
        }

        const lines = [];
        for (const exposure of exposures) {
          const newFunctionalCents = Math.round(
            Number(exposure.foreignBalance) * ratesByCurrency.get(exposure.currencyCode) * 100
          );
          const difference = newFunctionalCents - toCents(exposure.functionalBalance);
          if (difference === 0) continue;
          lines.push({
            accountId: exposure.accountId,
            description: `Revaluasi ${exposure.currencyCode} ${input.asOf}`,
            debit: '0.00',
            credit: '0.00',
            baseDebit: difference > 0 ? fromCents(difference) : '0.00',
            baseCredit: difference < 0 ? fromCents(Math.abs(difference)) : '0.00',
            revaluationCurrency: exposure.currencyCode
          });
          lines.push({
            accountId: difference > 0 ? input.gainAccountId : input.lossAccountId,
            description: `Selisih kurs ${exposure.accountCode} ${exposure.currencyCode}`,
            debit: difference < 0 ? fromCents(Math.abs(difference)) : '0.00',
            credit: difference > 0 ? fromCents(difference) : '0.00'
          });
        }
        if (!lines.length) throw new AppError(409, 'FX_REVALUATION_NO_ADJUSTMENT', 'Saldo mata uang asing sudah sesuai kurs penutupan');

        const runId = randomUUID();
        const journalId = await createEntry({
          entryDate: input.asOf,
          description: `Revaluasi mata uang asing per ${input.asOf}`,
          sourceType: 'fx_revaluation',
          sourceId: runId,
          createdBy: actorId,
          currencyCode: mappings.functionalCurrency,
          exchangeRate: 1,
          lines
        }, transaction);
        await db.query(
          `INSERT INTO accounting_fx_revaluation_runs
             (id, as_of_date, journal_id, exchange_rates, created_by)
           VALUES (:id, :asOf, :journalId, CAST(:rates AS jsonb), :actorId)`,
          {
            replacements: {
              id: runId,
              asOf: input.asOf,
              journalId,
              rates: JSON.stringify(Object.fromEntries(ratesByCurrency)),
              actorId
            },
            transaction
          }
        );
        return {
          id: runId,
          asOf: input.asOf,
          journalId,
          functionalCurrency: mappings.functionalCurrency,
          exchangeRates: Object.fromEntries(ratesByCurrency),
          adjustedAccounts: lines.filter((line) => line.revaluationCurrency).length,
          status: 'posted'
        };
      });
    },

    async getPosSettings(transaction) {
      const mappings = await getMappings(transaction);
      return { taxRate: String(mappings.taxRate ?? '0') };
    },

    async updateSettings(input) {
      const current = await getMappings();
      const next = {
        ...current,
        ...input,
        functionalCurrency: input.functionalCurrency ?? current.functionalCurrency ?? 'IDR',
        taxRate: input.taxRate === undefined ? current.taxRate : String(input.taxRate),
        paymentMethods: { ...current.paymentMethods, ...(input.paymentMethods ?? {}) }
      };
      if (next.functionalCurrency !== current.functionalCurrency) {
        const [journalCount] = await db.query(
          'SELECT count(*)::integer AS total FROM accounting_journals',
          { type: QueryTypes.SELECT }
        );
        if (Number(journalCount.total) > 0) {
          throw new AppError(409, 'FUNCTIONAL_CURRENCY_LOCKED', 'Mata uang fungsional tidak dapat diubah setelah jurnal dibuat');
        }
      }
      const codes = [...new Set([
        next.salesRevenue,
        next.inventory,
        next.cogs,
        next.taxPayable,
        next.receivables,
        next.payables,
        next.operatingExpense,
        next.inventoryLossExpense,
        next.fixedAssets,
        next.depreciationExpense,
        next.accumulatedDepreciation,
        next.retainedEarnings,
        next.giftCardsLiability,
        next.customerStoreCreditLiability,
        next.staffTipsLiability,
        ...Object.values(next.paymentMethods)
      ])];
      const accounts = await AccountingAccount.findAll({ where: { code: { [Op.in]: codes }, active: true } });
      if (accounts.length !== codes.length) {
        throw new AppError(400, 'INVALID_ACCOUNT_MAPPING', 'Semua pemetaan harus menunjuk akun aktif');
      }
      const byCode = new Map(accounts.map((account) => [account.code, account]));
      const expectedTypes = {
        salesRevenue: 'revenue',
        inventory: 'asset',
        cogs: 'expense',
        taxPayable: 'liability',
        receivables: 'asset',
        payables: 'liability',
        operatingExpense: 'expense',
        inventoryLossExpense: 'expense',
        fixedAssets: 'asset',
        depreciationExpense: 'expense',
        accumulatedDepreciation: 'asset',
        retainedEarnings: 'equity',
        giftCardsLiability: 'liability',
        customerStoreCreditLiability: 'liability',
        staffTipsLiability: 'liability'
      };
      for (const [key, expected] of Object.entries(expectedTypes)) {
        if (byCode.get(next[key]).type !== expected) {
          throw new AppError(400, 'INVALID_ACCOUNT_MAPPING', `Akun ${key} harus bertipe ${expected}`);
        }
      }
      for (const code of Object.values(next.paymentMethods)) {
        if (byCode.get(code).type !== 'asset') {
          throw new AppError(400, 'INVALID_ACCOUNT_MAPPING', 'Akun metode pembayaran harus bertipe aset');
        }
      }
      const [row] = await AccountingSetting.findOrCreate({
        where: { id: 'default' },
        defaults: { mappings: next, functionalCurrency: next.functionalCurrency }
      });
      await row.update({
        mappings: next,
        functionalCurrency: next.functionalCurrency
      });
      return next;
    },

    async createOpeningBalance(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return db.transaction(async (transaction) => {
        const duplicate = await AccountingJournal.findOne({
          where: { sourceType: 'opening_balance', entryDate: input.entryDate },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (duplicate) {
          throw new AppError(409, 'OPENING_BALANCE_EXISTS', 'Saldo awal untuk tanggal ini sudah pernah dicatat');
        }
        const mappings = await getMappings(transaction);
        const retainedEarnings = await findActiveAccountByCode(mappings.retainedEarnings, transaction);
        const lines = input.lines.map((line) => ({ ...line }));
        const debit = lines.reduce((sum, line) => sum + toCents(line.debit), 0);
        const credit = lines.reduce((sum, line) => sum + toCents(line.credit), 0);
        if (debit > credit) {
          lines.push({ accountId: retainedEarnings.id, debit: '0.00', credit: fromCents(debit - credit) });
        } else if (credit > debit) {
          lines.push({ accountId: retainedEarnings.id, debit: fromCents(credit - debit), credit: '0.00' });
        }
        const id = await createEntry({
          entryDate: input.entryDate,
          description: input.description,
          sourceType: 'opening_balance',
          branchId,
          createdBy: userId,
          lines
        }, transaction);
        return findJournal(id, transaction);
      });
    },

    async createCashTransaction(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return db.transaction(async (transaction) => {
        const mappings = await getMappings(transaction);
        const paymentCode = mappings.paymentMethods[input.paymentMethod];
        const paymentAccount = await findActiveAccountByCode(paymentCode, transaction);
        const counterpart = await AccountingAccount.findByPk(input.counterpartAccountId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!counterpart?.active) throw new AppError(400, 'INVALID_ACCOUNT', 'Akun lawan tidak ditemukan atau tidak aktif');
        if (counterpart.id === paymentAccount.id) {
          throw new AppError(400, 'INVALID_CASH_TRANSACTION', 'Akun kas/bank dan akun lawan harus berbeda');
        }
        const amount = fromCents(toCents(input.amount));
        const lines = input.direction === 'receipt'
          ? [
              { accountId: paymentAccount.id, debit: amount, credit: '0.00' },
              { accountId: counterpart.id, debit: '0.00', credit: amount }
            ]
          : [
              { accountId: counterpart.id, debit: amount, credit: '0.00' },
              { accountId: paymentAccount.id, debit: '0.00', credit: amount }
            ];
        const id = await createEntry({
          entryDate: input.entryDate,
          description: input.description,
          sourceType: 'cash_transaction',
          branchId,
          createdBy: userId,
          lines
        }, transaction);
        return findJournal(id, transaction);
      });
    },

    async createExpense(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return db.transaction(async (transaction) => {
        const mappings = await getMappings(transaction);
        const expenseAccount = input.accountId
          ? await AccountingAccount.findByPk(input.accountId, { transaction, lock: transaction.LOCK.UPDATE })
          : await findActiveAccountByCode(mappings.operatingExpense, transaction);
        if (!expenseAccount?.active || expenseAccount.type !== 'expense') {
          throw new AppError(400, 'INVALID_EXPENSE_ACCOUNT', 'Pilih akun beban yang aktif');
        }
        const paymentAccount = await findActiveAccountByCode(mappings.paymentMethods[input.paymentMethod], transaction);
        const amount = fromCents(toCents(input.amount));
        const id = await createEntry({
          entryDate: input.entryDate,
          description: input.description,
          sourceType: 'operating_expense',
          branchId,
          createdBy: userId,
          lines: [
            { accountId: expenseAccount.id, debit: amount, credit: '0.00' },
            { accountId: paymentAccount.id, debit: '0.00', credit: amount }
          ]
        }, transaction);
        return findJournal(id, transaction);
      });
    },

    async listOpenItems(kind) {
      const items = await AccountingOpenItem.findAll({
        where: { kind },
        include: [
          { model: Customer, as: 'customer', attributes: ['name'] },
          { model: Vendor, as: 'vendor', attributes: ['name'] },
          {
            model: AccountingOpenItemPayment, as: 'payments', separate: true,
            order: [['paidAt', 'DESC']]
          },
          ...(kind === 'receivable' ? [{
            model: AccountingReceivableFollowUp, as: 'followUps', separate: true,
            order: [['contactedAt', 'DESC'], ['id', 'DESC']]
          }] : [])
        ],
        order: [['issueDate', 'DESC'], ['createdAt', 'DESC']]
      });
      return items.map(mapOpenItem);
    },

    async receivablesAging(asOf = new Date().toISOString().slice(0, 10)) {
      const items = await AccountingOpenItem.findAll({
        where: { kind: 'receivable', status: { [Op.in]: ['open', 'partial'] } },
        attributes: ['total', 'settledAmount', 'dueDate', 'status']
      });
      const buckets = new Map([
        ['current', { count: 0, outstandingAmount: 0 }],
        ['1-30', { count: 0, outstandingAmount: 0 }],
        ['31-60', { count: 0, outstandingAmount: 0 }],
        ['61-90', { count: 0, outstandingAmount: 0 }],
        ['90+', { count: 0, outstandingAmount: 0 }]
      ]);
      for (const item of items) {
        const row = item.get({ plain: true });
        const bucket = mapOpenItem(item, asOf).agingBucket;
        const entry = buckets.get(bucket);
        if (!entry) continue;
        entry.count += 1;
        entry.outstandingAmount += toCents(row.total) - toCents(row.settledAmount);
      }
      const data = [...buckets.entries()].map(([bucket, value]) => ({
        bucket,
        count: value.count,
        outstandingAmount: fromCents(value.outstandingAmount)
      }));
      return {
        asOf,
        totalOutstanding: fromCents(data.reduce((sum, item) => sum + toCents(item.outstandingAmount), 0)),
        data
      };
    },

    async recordReceivableFollowUp(openItemId, input, userId) {
      return db.transaction(async (transaction) => {
        const item = await AccountingOpenItem.findByPk(openItemId, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingOpenItem }
        });
        if (!item || item.kind !== 'receivable') {
          throw new AppError(404, 'RECEIVABLE_NOT_FOUND', 'Tagihan piutang tidak ditemukan');
        }
        if (item.status === 'paid') {
          throw new AppError(409, 'RECEIVABLE_ALREADY_PAID', 'Tagihan lunas tidak memerlukan tindak lanjut');
        }
        const followUp = await AccountingReceivableFollowUp.create({
          id: randomUUID(),
          openItemId: item.id,
          contactMethod: input.contactMethod,
          note: input.note,
          contactedAt: input.contactedAt ?? new Date(),
          nextFollowUpAt: input.nextFollowUpAt ?? null,
          reminderNotifiedAt: null,
          createdBy: userId,
          createdAt: new Date()
        }, { transaction });
        return {
          id: followUp.id,
          openItemId: followUp.openItemId,
          contactMethod: followUp.contactMethod,
          note: followUp.note,
          contactedAt: followUp.contactedAt,
          nextFollowUpAt: followUp.nextFollowUpAt,
          reminderNotifiedAt: followUp.reminderNotifiedAt,
          createdBy: followUp.createdBy
        };
      });
    },

    async createReceivable(input, userId) {
      return db.transaction(async (transaction) => {
        const customer = await Customer.findByPk(input.customerId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!customer?.active) throw new AppError(400, 'INVALID_CUSTOMER', 'Pelanggan tidak ditemukan atau tidak aktif');
        const total = toCents(input.total);
        const tax = toCents(input.taxAmount ?? 0);
        if (tax > total) throw new AppError(400, 'INVALID_INVOICE_TAX', 'Pajak tidak boleh melebihi nilai tagihan');
        await assertCustomerCreditAvailable(customer, fromCents(total), transaction);
        const mappings = await getMappings(transaction);
        const receivables = await findActiveAccountByCode(mappings.receivables, transaction);
        const revenue = await findActiveAccountByCode(mappings.salesRevenue, transaction);
        const taxAccount = await findActiveAccountByCode(mappings.taxPayable, transaction);
        const item = await AccountingOpenItem.create({
          kind: 'receivable',
          customerId: customer.id,
          reference: input.reference,
          description: input.description,
          issueDate: input.issueDate,
          dueDate: input.dueDate ??
            (customer.creditLimit == null ? null : addDays(input.issueDate, customer.creditTermDays)),
          total: fromCents(total),
          createdBy: userId,
          sourceType: 'receivable_invoice'
        }, { transaction });
        const lines = [
          { accountId: receivables.id, debit: fromCents(total), credit: '0.00' },
          ...(total > tax ? [{ accountId: revenue.id, debit: '0.00', credit: fromCents(total - tax) }] : []),
          ...(tax ? [{ accountId: taxAccount.id, debit: '0.00', credit: fromCents(tax) }] : [])
        ];
        await createEntry({
          entryDate: input.issueDate,
          description: `Tagihan pelanggan ${input.reference}`,
          sourceType: 'receivable_invoice',
          sourceId: item.id,
          createdBy: userId,
          lines
        }, transaction);
        const created = await AccountingOpenItem.findByPk(item.id, {
          transaction,
          include: [
            { model: Customer, as: 'customer', attributes: ['name'] },
            { model: AccountingOpenItemPayment, as: 'payments' }
          ]
        });
        return mapOpenItem(created);
      });
    },

    async settleOpenItem(id, input, userId) {
      return db.transaction(async (transaction) => {
        const item = await AccountingOpenItem.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingOpenItem }
        });
        if (!item) throw new AppError(404, 'OPEN_ITEM_NOT_FOUND', 'Tagihan tidak ditemukan');
        const amount = toCents(input.amount);
        const outstanding = toCents(item.total) - toCents(item.settledAmount);
        if (amount <= 0 || amount > outstanding) {
          throw new AppError(409, 'INVALID_SETTLEMENT_AMOUNT', 'Pembayaran harus lebih dari nol dan tidak boleh melebihi sisa tagihan');
        }
        const mappings = await getMappings(transaction);
        const paymentCode = mappings.paymentMethods[input.paymentMethod];
        const paymentAccount = await findActiveAccountByCode(paymentCode, transaction);
        const balanceAccount = await findActiveAccountByCode(
          item.kind === 'receivable' ? mappings.receivables : mappings.payables,
          transaction
        );
        const paymentId = randomUUID();
        const amountText = fromCents(amount);
        const lines = item.kind === 'receivable'
          ? [
              { accountId: paymentAccount.id, debit: amountText, credit: '0.00' },
              { accountId: balanceAccount.id, debit: '0.00', credit: amountText }
            ]
          : [
              { accountId: balanceAccount.id, debit: amountText, credit: '0.00' },
              { accountId: paymentAccount.id, debit: '0.00', credit: amountText }
            ];
        const journalId = await createEntry({
          entryDate: input.paidAt,
          description: `${item.kind === 'receivable' ? 'Penerimaan piutang' : 'Pembayaran utang'} ${item.reference}`,
          sourceType: 'open_item_payment',
          sourceId: paymentId,
          createdBy: userId,
          lines
        }, transaction);
        const settledAmount = toCents(item.settledAmount) + amount;
        await AccountingOpenItemPayment.create({
          id: paymentId,
          openItemId: item.id,
          paidAt: input.paidAt,
          amount: amountText,
          paymentMethod: input.paymentMethod,
          journalId,
          createdBy: userId
        }, { transaction });
        await item.update({
          settledAmount: fromCents(settledAmount),
          status: settledAmount === toCents(item.total) ? 'paid' : 'partial'
        }, { transaction });
        return {
          id: item.id,
          settledAmount: fromCents(settledAmount),
          outstandingAmount: fromCents(toCents(item.total) - settledAmount),
          status: item.status
        };
      });
    },

    async listParties(kind) {
      const Model = kind === 'customer' ? Customer : Vendor;
      const rows = await Model.findAll({
        where: { active: true },
        attributes: ['id', 'name'],
        order: [['name', 'ASC']]
      });
      return rows.map(({ id, name }) => ({ id, name }));
    },

    async listAssets() {
      const equipment = await Equipment.findAll({
        where: { active: true },
        include: [{
          model: AccountingAssetSchedule,
          as: 'accountingSchedule',
          include: [{ model: AccountingAssetDepreciation, as: 'depreciations' }]
        }],
        order: [['name', 'ASC']]
      });
      const equipmentIds = equipment.map((record) => record.id);
      const acquisitionJournals = equipmentIds.length
        ? await AccountingJournal.findAll({
            where: {
              sourceType: 'fixed_asset_acquisition',
              sourceId: { [Op.in]: equipmentIds }
            },
            attributes: ['sourceId']
          })
        : [];
      const capitalizedIds = new Set(acquisitionJournals.map((journal) => journal.sourceId));
      return equipment.map((record) => {
        const row = record.get({ plain: true });
        const schedule = row.accountingSchedule;
        const accumulated = (schedule?.depreciations ?? []).reduce(
          (sum, depreciation) => sum + toCents(depreciation.amount),
          0
        );
        return {
          id: row.id,
          name: row.name,
          assetTag: row.assetTag,
          purchaseDate: row.purchaseDate,
          purchaseCost: row.purchaseCost,
          status: row.status,
          capitalized: capitalizedIds.has(row.id),
          schedule: schedule ? {
            id: schedule.id,
            residualValue: schedule.residualValue,
            usefulLifeMonths: schedule.usefulLifeMonths,
            startDate: schedule.startDate,
            active: schedule.active,
            accumulatedDepreciation: fromCents(accumulated),
            netBookValue: fromCents(Math.max(0, toCents(row.purchaseCost) - accumulated))
          } : null
        };
      });
    },

    async capitalizeAsset(equipmentId, input, userId) {
      return db.transaction(async (transaction) => {
        const equipment = await Equipment.findByPk(equipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!equipment || !equipment.active || equipment.status === 'disposed') {
          throw new AppError(404, 'FIXED_ASSET_NOT_FOUND', 'Aset aktif tidak ditemukan');
        }
        if (!equipment.purchaseDate || toCents(equipment.purchaseCost) <= 0) {
          throw new AppError(400, 'INVALID_FIXED_ASSET', 'Tanggal pembelian dan harga perolehan aset diperlukan');
        }
        if (input.entryDate < equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_ASSET_ACQUISITION_DATE', 'Tanggal jurnal tidak boleh sebelum tanggal pembelian aset');
        }
        const existing = await AccountingJournal.findOne({
          where: { sourceType: 'fixed_asset_acquisition', sourceId: equipment.id },
          transaction
        });
        if (existing) return findJournal(existing.id, transaction);
        const mappings = await getMappings(transaction);
        const assetAccount = await findActiveAccountByCode(mappings.fixedAssets, transaction);
        const paymentAccount = await findActiveAccountByCode(
          mappings.paymentMethods[input.paymentMethod],
          transaction
        );
        const amount = fromCents(toCents(equipment.purchaseCost));
        const journalId = await createEntry({
          entryDate: input.entryDate,
          description: `Perolehan aset ${equipment.name}`,
          sourceType: 'fixed_asset_acquisition',
          sourceId: equipment.id,
          createdBy: userId,
          lines: [
            { accountId: assetAccount.id, debit: amount, credit: '0.00' },
            { accountId: paymentAccount.id, debit: '0.00', credit: amount }
          ]
        }, transaction);
        return findJournal(journalId, transaction);
      });
    },

    async configureAsset(equipmentId, input) {
      return db.transaction(async (transaction) => {
        const equipment = await Equipment.findByPk(equipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!equipment || !equipment.active || equipment.status === 'disposed' || !equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_FIXED_ASSET', 'Aset aktif dengan tanggal pembelian diperlukan untuk penyusutan');
        }
        const acquisition = await AccountingJournal.findOne({
          where: { sourceType: 'fixed_asset_acquisition', sourceId: equipmentId },
          transaction
        });
        if (!acquisition) {
          throw new AppError(409, 'ASSET_NOT_CAPITALIZED', 'Catat perolehan aset sebelum membuat jadwal penyusutan');
        }
        if (input.startDate < equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_DEPRECIATION_START', 'Tanggal mulai penyusutan tidak boleh sebelum tanggal pembelian');
        }
        if (toCents(input.residualValue) > toCents(equipment.purchaseCost)) {
          throw new AppError(400, 'INVALID_RESIDUAL_VALUE', 'Nilai residu tidak boleh melebihi harga perolehan');
        }
        const schedule = await AccountingAssetSchedule.findOne({
          where: { equipmentId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (schedule) {
          const depreciationCount = await AccountingAssetDepreciation.count({
            where: { scheduleId: schedule.id },
            transaction
          });
          if (depreciationCount) {
            throw new AppError(409, 'ASSET_ALREADY_DEPRECIATED', 'Jadwal tidak dapat diubah setelah penyusutan diposting');
          }
          await schedule.update(input, { transaction });
          return schedule;
        }
        return AccountingAssetSchedule.create({ equipmentId, ...input }, { transaction });
      });
    },

    async postAssetDepreciation(equipmentId, input, userId) {
      return db.transaction(async (transaction) => {
        const schedule = await AccountingAssetSchedule.findOne({
          where: { equipmentId, active: true },
          include: [{ model: Equipment, as: 'equipment' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingAssetSchedule }
        });
        if (!schedule || !schedule.equipment?.active || schedule.equipment.status === 'disposed') {
          throw new AppError(404, 'ASSET_SCHEDULE_NOT_FOUND', 'Jadwal penyusutan aset aktif tidak ditemukan');
        }
        const periodDate = `${input.periodDate.slice(0, 7)}-01`;
        const startMonth = `${schedule.startDate.slice(0, 7)}-01`;
        const monthNumber = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
        if (monthNumber(periodDate) < monthNumber(startMonth)) {
          throw new AppError(400, 'INVALID_DEPRECIATION_PERIOD', 'Periode penyusutan mendahului tanggal mulai aset');
        }
        const existing = await AccountingAssetDepreciation.findOne({
          where: { scheduleId: schedule.id, periodDate },
          transaction
        });
        if (existing) throw new AppError(409, 'DEPRECIATION_ALREADY_POSTED', 'Penyusutan untuk periode ini sudah diposting');
        const latest = await AccountingAssetDepreciation.findOne({
          where: { scheduleId: schedule.id },
          order: [['periodDate', 'DESC']],
          transaction
        });
        const expectedMonth = latest ? monthNumber(latest.periodDate) + 1 : monthNumber(startMonth);
        if (monthNumber(periodDate) !== expectedMonth) {
          throw new AppError(409, 'DEPRECIATION_PERIOD_GAP', 'Penyusutan harus diposting berurutan setiap bulan');
        }
        const rows = await AccountingAssetDepreciation.findAll({
          where: { scheduleId: schedule.id },
          attributes: ['amount'],
          transaction
        });
        const accumulated = rows.reduce((sum, row) => sum + toCents(row.amount), 0);
        const depreciable = toCents(schedule.equipment.purchaseCost) - toCents(schedule.residualValue);
        const remaining = depreciable - accumulated;
        if (remaining <= 0) throw new AppError(409, 'ASSET_FULLY_DEPRECIATED', 'Nilai aset sudah disusutkan sepenuhnya');
        const amount = Math.min(Math.round(depreciable / schedule.usefulLifeMonths), remaining);
        const mappings = await getMappings(transaction);
        const expenseAccount = await findActiveAccountByCode(mappings.depreciationExpense, transaction);
        const accumulatedAccount = await findActiveAccountByCode(mappings.accumulatedDepreciation, transaction);
        const depreciationId = randomUUID();
        const journalId = await createEntry({
          entryDate: periodDate,
          description: `Penyusutan ${schedule.equipment.name} · ${periodDate.slice(0, 7)}`,
          sourceType: 'asset_depreciation',
          sourceId: depreciationId,
          createdBy: userId,
          lines: [
            { accountId: expenseAccount.id, debit: fromCents(amount), credit: '0.00' },
            { accountId: accumulatedAccount.id, debit: '0.00', credit: fromCents(amount) }
          ]
        }, transaction);
        const record = await AccountingAssetDepreciation.create({
          id: depreciationId,
          scheduleId: schedule.id,
          periodDate,
          amount: fromCents(amount),
          journalId,
          createdBy: userId
        }, { transaction });
        return record;
      });
    },

    async postScheduledDepreciations(periodDate, userId = null) {
      const parsedPeriod = new Date(`${periodDate}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(periodDate) ||
          Number.isNaN(parsedPeriod.getTime()) || parsedPeriod.toISOString().slice(0, 10) !== periodDate) {
        throw new AppError(400, 'INVALID_DEPRECIATION_PERIOD', 'Periode penyusutan harus berupa tanggal ISO yang valid');
      }
      const targetMonth = monthStart(periodDate);
      const schedules = await AccountingAssetSchedule.findAll({
        where: { active: true },
        include: [{ model: Equipment, as: 'equipment', attributes: ['id', 'active', 'status'] }],
        order: [['startDate', 'ASC'], ['equipmentId', 'ASC']]
      });
      const summary = { periodDate: targetMonth, posted: [], skipped: [], failures: [] };
      for (const schedule of schedules) {
        if (!schedule.equipment?.active || schedule.equipment.status === 'disposed') {
          summary.skipped.push({ equipmentId: schedule.equipmentId, reason: 'asset_inactive_or_disposed' });
          continue;
        }
        let period = monthStart(schedule.startDate);
        if (period > targetMonth) {
          summary.skipped.push({ equipmentId: schedule.equipmentId, reason: 'not_due' });
          continue;
        }
        const existingRows = await AccountingAssetDepreciation.findAll({
          where: { scheduleId: schedule.id },
          attributes: ['periodDate']
        });
        const postedPeriods = new Set(existingRows.map((row) => row.periodDate));
        while (period <= targetMonth) {
          if (!postedPeriods.has(period)) {
            try {
              const record = await this.postAssetDepreciation(
                schedule.equipmentId,
                { periodDate: period },
                userId
              );
              summary.posted.push({
                equipmentId: schedule.equipmentId,
                periodDate: period,
                depreciationId: record.id
              });
            } catch (error) {
              summary.failures.push({
                equipmentId: schedule.equipmentId,
                periodDate: period,
                error
              });
              break;
            }
          }
          period = nextMonth(period);
        }
      }
      return summary;
    },

    async postInventoryLossJournal(loss, transaction) {
      const existing = await AccountingJournal.findOne({
        where: { sourceType: 'inventory_loss', sourceId: loss.id },
        transaction
      });
      if (existing) return existing;
      const amount = toCents(loss.totalCost);
      if (!amount) return null;
      const mappings = await getMappings(transaction);
      const expense = await findActiveAccountByCode(mappings.inventoryLossExpense, transaction);
      const inventory = await findActiveAccountByCode(mappings.inventory, transaction);
      return createEntry({
        entryDate: loss.occurredAt,
        description: `Penghapusan persediaan: ${loss.itemName} (${loss.reason})`,
        sourceType: 'inventory_loss',
        sourceId: loss.id,
        createdBy: loss.actorId,
        lines: [
          { accountId: expense.id, debit: fromCents(amount), credit: '0.00' },
          { accountId: inventory.id, debit: '0.00', credit: fromCents(amount) }
        ]
      }, transaction);
    },

    async postInventoryAdjustmentJournal({ eventId, eventType, occurredAt, actorId, valueDelta }, transaction) {
      const sourceType = eventType === 'stocktake' ? 'inventory_stocktake' : 'inventory_adjustment';
      const existing = await AccountingJournal.findOne({
        where: { sourceType, sourceId: eventId },
        transaction
      });
      if (existing) return existing;
      const amount = Math.abs(toCents(valueDelta));
      if (!amount) return null;
      const mappings = await getMappings(transaction);
      const inventory = await findActiveAccountByCode(mappings.inventory, transaction);
      const adjustmentAccount = await findActiveAccountByCode(mappings.inventoryLossExpense, transaction);
      const increase = toCents(valueDelta) > 0;
      return createEntry({
        entryDate: new Date(occurredAt).toISOString().slice(0, 10),
        description: `Penyesuaian nilai persediaan (${eventType})`,
        sourceType,
        sourceId: eventId,
        createdBy: actorId,
        lines: increase
          ? [
              { accountId: inventory.id, debit: fromCents(amount), credit: '0.00' },
              { accountId: adjustmentAccount.id, debit: '0.00', credit: fromCents(amount) }
            ]
          : [
              { accountId: adjustmentAccount.id, debit: fromCents(amount), credit: '0.00' },
              { accountId: inventory.id, debit: '0.00', credit: fromCents(amount) }
            ]
      }, transaction);
    },

    async postSaleJournal(sale, transaction) {
      const existing = await AccountingJournal.findOne({
        where: { sourceType: 'pos_sale', sourceId: sale.id },
        transaction
      });
      if (existing) return existing;
      const mappings = await getMappings(transaction);
      const onAccount = sale.paymentMethod === 'on_account';
      const giftCardAmount = toCents(String(sale.giftCardAmount ?? '0'));
      const storeCreditAmount = toCents(String(sale.storeCreditAmount ?? '0'));
      const total = toCents(sale.total);
      if (giftCardAmount + storeCreditAmount > total) {
        throw new AppError(409, 'INVALID_CUSTOMER_CREDIT_TENDER', 'Gift card and store credit cannot exceed sale total');
      }
      const externalTender = total - giftCardAmount - storeCreditAmount;
      const mixedTenderAccounts = new Map();
      if (sale.paymentMethod === 'mixed') {
        if (!Array.isArray(sale.paymentBreakdown) || sale.paymentBreakdown.length < 2) {
          throw new AppError(409, 'INVALID_SPLIT_TENDERS', 'Detail pembayaran campuran tidak valid');
        }
        let mixedTenderTotal = 0;
        for (const tender of sale.paymentBreakdown) {
          const amount = toCents(String(tender.amount));
          const code = mappings.paymentMethods[tender.method];
          if (!Number.isSafeInteger(amount) || amount <= 0 || !code || !['cash', 'qris', 'edc'].includes(tender.method)) {
            throw new AppError(409, 'INVALID_SPLIT_TENDERS', 'Metode atau nominal pembayaran campuran tidak valid');
          }
          mixedTenderTotal += amount;
          mixedTenderAccounts.set(code, (mixedTenderAccounts.get(code) ?? 0) + amount);
        }
        if (mixedTenderTotal !== externalTender) {
          throw new AppError(409, 'SPLIT_TENDER_TOTAL_MISMATCH', 'Detail pembayaran campuran tidak sama dengan total transaksi');
        }
      }
      const paymentAccount = onAccount || ['gift_card', 'store_credit'].includes(sale.paymentMethod)
        || sale.paymentMethod === 'mixed' ? null
        : mappings.paymentMethods[sale.paymentMethod ?? 'cash'];
      if (externalTender > 0 && !paymentAccount && !onAccount && sale.paymentMethod !== 'mixed') {
        throw new AppError(409, 'UNMAPPED_PAYMENT_METHOD', 'Metode pembayaran belum dipetakan ke akun kas atau bank');
      }
      let customer;
      if (onAccount) {
        if (!sale.customerId) {
          throw new AppError(409, 'CUSTOMER_REQUIRED_FOR_CREDIT', 'Pelanggan wajib untuk transaksi tempo');
        }
        customer = await Customer.findByPk(sale.customerId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!customer?.active) throw new AppError(409, 'INVALID_CUSTOMER', 'Pelanggan transaksi tempo tidak aktif');
        await assertCustomerCreditAvailable(customer, total, transaction, { requireConfiguredLimit: true });
      }
      if (giftCardAmount > 0 && !mappings.giftCardsLiability) {
        throw new AppError(409, 'UNMAPPED_GIFT_CARD_LIABILITY', 'Akun liabilitas gift card belum dipetakan');
      }
      if (storeCreditAmount > 0 && !mappings.customerStoreCreditLiability) {
        throw new AppError(409, 'UNMAPPED_STORE_CREDIT_LIABILITY', 'Akun liabilitas store credit belum dipetakan');
      }
      const accounts = await AccountingAccount.findAll({
        where: {
          code: { [Op.in]: [...new Set([
            ...(paymentAccount ? [paymentAccount] : []),
            ...mixedTenderAccounts.keys(),
            ...(onAccount ? [mappings.receivables] : []),
            ...(giftCardAmount > 0 ? [mappings.giftCardsLiability] : []),
            ...(storeCreditAmount > 0 ? [mappings.customerStoreCreditLiability] : []),
            ...(toCents(sale.tipAmount ?? 0) > 0 ? [mappings.staffTipsLiability] : []),
            mappings.salesRevenue, mappings.taxPayable, mappings.cogs, mappings.inventory
          ])] },
          active: true
        },
        transaction
      });
      const accountByCode = new Map(accounts.map((account) => [account.code, account]));
      const accountId = (code) => {
        const account = accountByCode.get(code);
        if (!account) throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', `Akun ${code} tidak tersedia`);
        return account.id;
      };
      const entryDate = new Date(sale.createdAt ?? Date.now()).toISOString().slice(0, 10);
      await ensureOpenPeriod(entryDate, transaction);
      const revenue = toCents(sale.subtotal) - toCents(sale.discountAmount) + toCents(sale.shippingAmount ?? 0);
      const tax = toCents(sale.taxAmount);
      const tip = toCents(sale.tipAmount ?? 0);
      const cogs = (sale.items ?? []).reduce(
        (sum, item) => sum + amountForQuantity(item.costPrice, item.quantity),
        0
      );
      const lines = [
        ...(sale.paymentMethod === 'mixed'
          ? [...mixedTenderAccounts].map(([code, amount]) => ({
              accountId: accountId(code), debit: fromCents(amount), credit: '0.00'
            }))
          : externalTender > 0 ? [{
          accountId: onAccount ? accountId(mappings.receivables) : accountId(paymentAccount),
          debit: fromCents(externalTender),
          credit: '0.00'
        }] : []),
        ...(giftCardAmount > 0 ? [{
          accountId: accountId(mappings.giftCardsLiability),
          debit: fromCents(giftCardAmount),
          credit: '0.00'
        }] : []),
        ...(storeCreditAmount > 0 ? [{
          accountId: accountId(mappings.customerStoreCreditLiability),
          debit: fromCents(storeCreditAmount),
          credit: '0.00'
        }] : []),
        ...(revenue ? [{ accountId: accountId(mappings.salesRevenue), debit: '0.00', credit: fromCents(revenue) }] : []),
        ...(tax ? [{ accountId: accountId(mappings.taxPayable), debit: '0.00', credit: fromCents(tax) }] : []),
        ...(tip ? [{ accountId: accountId(mappings.staffTipsLiability), debit: '0.00', credit: fromCents(tip) }] : []),
        ...(cogs ? [
          { accountId: accountId(mappings.cogs), debit: fromCents(cogs), credit: '0.00' },
          { accountId: accountId(mappings.inventory), debit: '0.00', credit: fromCents(cogs) }
        ] : [])
      ];
      if (!lines.length) return null;
      const journal = await createEntry({
        entryDate,
        description: `Penjualan POS ${sale.id}`,
        sourceType: 'pos_sale',
        sourceId: sale.id,
        createdBy: sale.userId,
        lines
      }, transaction);
      if (onAccount) {
        await AccountingOpenItem.create({
          kind: 'receivable',
          customerId: customer.id,
          reference: sale.id,
          description: `Penjualan tempo POS ${sale.id}`,
          issueDate: entryDate,
          dueDate: addDays(entryDate, customer.creditTermDays),
          total: fromCents(total),
          createdBy: sale.userId,
          sourceType: 'pos_sale',
          sourceId: sale.id
        }, { transaction });
      }
      return journal;
    },

    async postGiftCardIssueJournal({ giftCardId, amount, paymentMethod, createdBy }, transaction) {
      const existing = await AccountingJournal.findOne({
        where: { sourceType: 'gift_card_issue', sourceId: giftCardId },
        transaction
      });
      if (existing) return existing;
      const mappings = await getMappings(transaction);
      const paymentAccount = mappings.paymentMethods[paymentMethod];
      if (!paymentAccount) {
        throw new AppError(409, 'UNMAPPED_PAYMENT_METHOD', 'Metode pembayaran belum dipetakan ke akun kas atau bank');
      }
      const cashAccount = await findActiveAccountByCode(paymentAccount, transaction);
      const liabilityAccount = await findActiveAccountByCode(mappings.giftCardsLiability, transaction);
      const entryDate = new Date().toISOString().slice(0, 10);
      return createEntry({
        entryDate,
        description: `Penerbitan gift card ${giftCardId}`,
        sourceType: 'gift_card_issue',
        sourceId: giftCardId,
        createdBy,
        lines: [
          { accountId: cashAccount.id, debit: amount, credit: '0.00' },
          { accountId: liabilityAccount.id, debit: '0.00', credit: amount }
        ]
      }, transaction);
    },

    async postSaleReturnJournal(saleReturn, transaction) {
      const existing = await AccountingJournal.findOne({
        where: { sourceType: 'pos_sale_return', sourceId: saleReturn.id },
        transaction
      });
      if (existing) return existing;
      const mappings = await getMappings(transaction);
      const refund = toCents(saleReturn.refundAmount);
      const giftCardRefund = toCents(String(saleReturn.giftCardRefundAmount ?? '0'));
      const storeCreditRefund = toCents(String(saleReturn.storeCreditRefundAmount ?? '0'));
      if (giftCardRefund + storeCreditRefund > refund) {
        throw new AppError(409, 'INVALID_CREDIT_REFUND', 'Gift card and store credit refunds cannot exceed the return amount');
      }
      const externalRefund = refund - giftCardRefund - storeCreditRefund;
      const paymentAccount = externalRefund > 0
        ? mappings.paymentMethods[saleReturn.refundPaymentMethod]
        : null;
      if (externalRefund > 0 && !paymentAccount) {
        throw new AppError(409, 'UNMAPPED_PAYMENT_METHOD', 'Metode refund belum dipetakan ke akun kas atau bank');
      }
      const accountCodes = [...new Set([
        ...(paymentAccount ? [paymentAccount] : []),
        ...(giftCardRefund > 0 ? [mappings.giftCardsLiability] : []),
        ...(storeCreditRefund > 0 ? [mappings.customerStoreCreditLiability] : []),
        mappings.salesRevenue,
        mappings.taxPayable,
        mappings.inventory,
        mappings.cogs
      ])];
      const accounts = await AccountingAccount.findAll({
        where: { code: { [Op.in]: accountCodes }, active: true },
        transaction
      });
      const accountByCode = new Map(accounts.map((account) => [account.code, account]));
      const accountId = (code) => {
        const account = accountByCode.get(code);
        if (!account) throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', `Akun ${code} tidak tersedia`);
        return account.id;
      };
      const revenue = toCents(saleReturn.revenueAmount);
      const tax = toCents(saleReturn.taxAmount);
      const restockedCost = toCents(saleReturn.restockedCost);
      const lines = [
        ...(revenue ? [{ accountId: accountId(mappings.salesRevenue), debit: fromCents(revenue), credit: '0.00' }] : []),
        ...(tax ? [{ accountId: accountId(mappings.taxPayable), debit: fromCents(tax), credit: '0.00' }] : []),
        ...(externalRefund ? [{ accountId: accountId(paymentAccount), debit: '0.00', credit: fromCents(externalRefund) }] : []),
        ...(giftCardRefund ? [{
          accountId: accountId(mappings.giftCardsLiability),
          debit: '0.00',
          credit: fromCents(giftCardRefund)
        }] : []),
        ...(storeCreditRefund ? [{
          accountId: accountId(mappings.customerStoreCreditLiability),
          debit: '0.00',
          credit: fromCents(storeCreditRefund)
        }] : []),
        ...(restockedCost ? [
          { accountId: accountId(mappings.inventory), debit: fromCents(restockedCost), credit: '0.00' },
          { accountId: accountId(mappings.cogs), debit: '0.00', credit: fromCents(restockedCost) }
        ] : [])
      ];
      if (!lines.length) return null;
      const entryDate = new Date(saleReturn.createdAt ?? Date.now()).toISOString().slice(0, 10);
      return createEntry({
        entryDate,
        description: `Retur penjualan POS ${saleReturn.saleId}`,
        sourceType: 'pos_sale_return',
        sourceId: saleReturn.id,
        createdBy: saleReturn.actorId,
        lines
      }, transaction);
    },

    async postPurchaseJournal(purchase, transaction) {
      const existing = await AccountingJournal.findOne({
        where: { sourceType: 'pos_purchase', sourceId: purchase.id },
        transaction
      });
      if (existing) return existing;
      const mappings = await getMappings(transaction);
      const accounts = await AccountingAccount.findAll({
        where: { code: { [Op.in]: [mappings.inventory, mappings.payables] }, active: true },
        transaction
      });
      const accountByCode = new Map(accounts.map((account) => [account.code, account]));
      const inventory = accountByCode.get(mappings.inventory);
      const payables = accountByCode.get(mappings.payables);
      if (!inventory || !payables) {
        throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', 'Akun persediaan atau utang usaha tidak tersedia');
      }
      const amount = toCents(purchase.total);
      if (!amount) return null;
      const entryDate = purchase.purchaseDate;
      const journalId = await createEntry({
        entryDate,
        description: `Pembelian ${purchase.invoiceNumber || purchase.id}`,
        sourceType: 'pos_purchase',
        sourceId: purchase.id,
        lines: [
          { accountId: inventory.id, debit: fromCents(amount), credit: '0.00' },
          { accountId: payables.id, debit: '0.00', credit: fromCents(amount) }
        ]
      }, transaction);
      await AccountingOpenItem.create({
        kind: 'payable',
        vendorId: purchase.vendorId,
        reference: purchase.invoiceNumber || purchase.id,
        description: `Pembelian ${purchase.invoiceNumber || purchase.id}`,
        issueDate: entryDate,
        dueDate: purchase.dueDate ?? entryDate,
        total: fromCents(amount),
        sourceType: 'pos_purchase',
        sourceId: purchase.id
      }, { transaction });
      return journalId;
    },

    async postPurchaseReceiptJournal(receipt, transaction) {
      const sourceType = 'po_receipt';
      const existing = await AccountingJournal.findOne({
        where: { sourceType, sourceId: receipt.id },
        transaction
      });
      if (existing) return existing.id;
      const amount = toCents(receipt.total);
      if (!amount) return null;
      const mappings = await getMappings(transaction);
      const inventory = await findActiveAccountByCode(mappings.inventory, transaction);
      const payables = await findActiveAccountByCode(mappings.payables, transaction);
      const reference = receipt.invoiceNumber || receipt.id;
      const description = `Penerimaan PO ${reference}`;
      const journalId = await createEntry({
        entryDate: receipt.receivedDate,
        description,
        sourceType,
        sourceId: receipt.id,
        createdBy: receipt.createdBy,
        lines: [
          { accountId: inventory.id, debit: fromCents(amount), credit: '0.00' },
          { accountId: payables.id, debit: '0.00', credit: fromCents(amount) }
        ]
      }, transaction);
      await AccountingOpenItem.create({
        kind: 'payable',
        vendorId: receipt.vendorId,
        reference,
        description,
        issueDate: receipt.receivedDate,
        dueDate: receipt.dueDate ?? receipt.receivedDate,
        total: fromCents(amount),
        sourceType,
        sourceId: receipt.id,
        createdBy: receipt.createdBy
      }, { transaction });
      return journalId;
    },

    async closePeriod({ startDate, endDate }, userId) {
      return db.transaction(async (transaction) => {
        const existing = await AccountingPeriod.findOne({
          where: {
            startDate: { [Op.lte]: endDate },
            endDate: { [Op.gte]: startDate }
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (existing) {
          if (existing.startDate === startDate && existing.endDate === endDate) {
            if (existing.status === 'closed') return existing;
            await storeOperations.assertAccountingPeriodReady({ startDate, endDate, transaction });
            await existing.update({ status: 'closed', closedBy: userId, closedAt: new Date() }, { transaction });
            await AccountingPeriodEvent.create({
              id: randomUUID(),
              accountingPeriodId: existing.id,
              eventType: 'closed',
              actorId: userId
            }, { transaction });
            return existing;
          }
          throw new AppError(409, 'ACCOUNTING_PERIOD_OVERLAP', 'Periode tutup buku bertumpang tindih dengan periode yang sudah ditutup');
        }
        await storeOperations.assertAccountingPeriodReady({ startDate, endDate, transaction });
        const period = await AccountingPeriod.create({
          startDate,
          endDate,
          status: 'closed',
          closedBy: userId
        }, { transaction });
        await AccountingPeriodEvent.create({
          id: randomUUID(),
          accountingPeriodId: period.id,
          eventType: 'closed',
          actorId: userId
        }, { transaction });
        return period;
      });
    },

    async reopenPeriod(id, reason, userId) {
      return db.transaction(async (transaction) => {
        const period = await AccountingPeriod.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!period) throw new AppError(404, 'ACCOUNTING_PERIOD_NOT_FOUND', 'Periode akuntansi tidak ditemukan');
        if (period.status !== 'closed') {
          throw new AppError(409, 'ACCOUNTING_PERIOD_NOT_CLOSED', 'Hanya periode yang ditutup dapat dibuka kembali');
        }
        const normalizedReason = String(reason ?? '').trim();
        if (!normalizedReason || normalizedReason.length > 500) {
          throw new AppError(400, 'ACCOUNTING_PERIOD_REOPEN_REASON_REQUIRED', 'Alasan pembukaan kembali wajib diisi');
        }
        const reopenedAt = new Date();
        await period.update({
          status: 'open',
          reopenedBy: userId,
          reopenedAt,
          reopenReason: normalizedReason
        }, { transaction });
        await AccountingPeriodEvent.create({
          id: randomUUID(),
          accountingPeriodId: period.id,
          eventType: 'reopened',
          reason: normalizedReason,
          actorId: userId,
          occurredAt: reopenedAt
        }, { transaction });
        return period;
      });
    },

    async listPeriods() {
      return AccountingPeriod.findAll({
        include: [{ model: AccountingPeriodEvent, as: 'events', separate: true, order: [['occurredAt', 'DESC']] }],
        order: [['startDate', 'DESC']]
      });
    },

    async report(type, range) {
      const supported = [
        'trial-balance', 'income-statement', 'balance-sheet', 'general-ledger',
        'cash-flow', 'inventory', 'receivables', 'payables', 'sales', 'purchases', 'tax'
      ];
      if (!supported.includes(type)) throw new AppError(404, 'REPORT_NOT_FOUND', 'Jenis laporan akuntansi tidak ditemukan');
      if (type === 'inventory') {
        const [products, materials] = await Promise.all([
          Product.findAll({ where: { active: true }, order: [['name', 'ASC']] }),
          RawMaterial.findAll({ where: { active: true }, order: [['name', 'ASC']] })
        ]);
        const data = [
          ...products.map((item) => ({
            name: item.name, sku: item.sku, quantity: item.stock, unit: item.unit,
            value: fromCents(amountForQuantity(item.costPrice, item.stock)), inventoryType: 'produk'
          })),
          ...materials.map((item) => ({
            name: item.name, sku: item.sku, quantity: item.stock, unit: item.unit,
            value: fromCents(amountForQuantity(item.unitCost, item.stock)), inventoryType: 'bahan baku'
          }))
        ];
        return { from: range.from, to: range.to, totalValue: fromCents(data.reduce((sum, item) => sum + toCents(item.value), 0)), data };
      }

      const cumulative = type === 'trial-balance' || type === 'balance-sheet' || type === 'receivables' || type === 'payables' || type === 'tax';
      const entries = await reportEntries({ ...range, cumulative });
      const balances = summarize(entries);
      if (type === 'general-ledger') {
        return { from: range.from, to: range.to, entries: entries.map(mapEntry) };
      }
      if (type === 'income-statement') {
        const data = balances.filter((row) => ['revenue', 'expense'].includes(row.type));
        const revenue = data.filter((row) => row.type === 'revenue').reduce((sum, row) => sum + toCents(row.balance), 0);
        const expenses = data.filter((row) => row.type === 'expense').reduce((sum, row) => sum + toCents(row.balance), 0);
        return { from: range.from, to: range.to, revenue: fromCents(revenue), expenses: fromCents(expenses), netProfit: fromCents(revenue - expenses), data };
      }
      if (type === 'balance-sheet') {
        const data = balances.filter((row) => ['asset', 'liability', 'equity'].includes(row.type));
        const incomeRows = balances.filter((row) => ['revenue', 'expense'].includes(row.type));
        const netIncomeCents = incomeRows
          .filter((row) => row.type === 'revenue').reduce((sum, row) => sum + toCents(row.balance), 0)
          - incomeRows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + toCents(row.balance), 0);
        const netIncome = fromCents(netIncomeCents);
        if (netIncomeCents) {
          data.push({
            accountId: 'current-earnings',
            code: '—',
            name: 'Laba berjalan',
            type: 'equity',
            normalBalance: 'credit',
            debit: '0.00',
            credit: '0.00',
            balance: netIncome
          });
        }
        const totalFor = (accountType) => data
          .filter((row) => row.type === accountType)
          .reduce((sum, row) => sum + toCents(row.balance), 0);
        return {
          asOf: range.to,
          assets: fromCents(totalFor('asset')),
          liabilities: fromCents(totalFor('liability')),
          equity: fromCents(totalFor('equity')),
          netIncome,
          data
        };
        return {
          asOf: range.to,
          assets: fromCents(totalFor('asset')),
          liabilities: fromCents(totalFor('liability')),
          equity: fromCents(totalFor('equity')),
          netIncome,
          data
        };
      }
      if (type === 'cash-flow') {
        const accounts = await AccountingAccount.findAll({
          where: { code: { [Op.in]: Object.values((await getMappings()).paymentMethods) } }
        });
        const accountIds = new Set(accounts.map((account) => account.id));
        const lines = entries.flatMap((entry) => (entry.lines ?? []).filter((line) => accountIds.has(line.accountId)));
        const inflow = lines.reduce((sum, line) => sum + toCents(line.debit), 0);
        const outflow = lines.reduce((sum, line) => sum + toCents(line.credit), 0);
        return { from: range.from, to: range.to, inflow: fromCents(inflow), outflow: fromCents(outflow), netCashFlow: fromCents(inflow - outflow) };
      }
      const mappings = await getMappings();
      const accountType = type === 'receivables' ? mappings.receivables : type === 'payables' ? mappings.payables : null;
      const targetAccount = type === 'tax' ? mappings.taxPayable : accountType;
      const filtered = targetAccount
        ? balances.filter((row) => row.code === targetAccount)
        : balances;
      if (type === 'sales' || type === 'purchases') {
        const source = type === 'sales' ? 'pos_sale' : 'pos_purchase';
        const sourceEntries = entries.filter((entry) => entry.sourceType === source).map(mapEntry);
        return { from: range.from, to: range.to, count: sourceEntries.length, entries: sourceEntries };
      }
      const accountRows = type === 'trial-balance' ? balances : filtered;
      return { from: range.from, to: range.to, data: accountRows };
    },

    async forecastCashFlow({ asOf = new Date().toISOString().slice(0, 10), horizonDays = 90 } = {}) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
          Number.isNaN(Date.parse(`${asOf}T00:00:00.000Z`)) ||
          new Date(`${asOf}T00:00:00.000Z`).toISOString().slice(0, 10) !== asOf ||
          !Number.isInteger(horizonDays) || horizonDays < 7 || horizonDays > 365) {
        throw new AppError(400, 'INVALID_CASH_FLOW_FORECAST_RANGE', 'Tanggal awal atau horizon prakiraan arus kas tidak valid');
      }
      const mappings = await getMappings();
      const paymentAccounts = await cashFlowModels.AccountingAccount.findAll({
        where: { code: { [Op.in]: [...new Set(Object.values(mappings.paymentMethods))] }, active: true },
        attributes: ['id']
      });
      if (!paymentAccounts.length) {
        throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', 'Akun kas/bank untuk metode pembayaran belum tersedia');
      }
      const accountIds = paymentAccounts.map((account) => account.id);
      const historyStart = addDays(asOf, -89);
      const [balanceRows, historyRows, openItems] = await Promise.all([
        db.query(`
          SELECT COALESCE(SUM(l.debit - l.credit), 0)::numeric(16,2)::text AS balance
          FROM accounting_journal_lines l
          JOIN accounting_journals j ON j.id = l.journal_id
          WHERE l.account_id = ANY($accountIds::uuid[]) AND j.entry_date <= $asOf
        `, { bind: { accountIds, asOf }, type: QueryTypes.SELECT }),
        db.query(`
          SELECT j.source_type AS "sourceType",
                 COALESCE(SUM(GREATEST(l.debit - l.credit, 0)), 0)::numeric(16,2)::text AS inflow,
                 COALESCE(SUM(GREATEST(l.credit - l.debit, 0)), 0)::numeric(16,2)::text AS outflow
          FROM accounting_journal_lines l
          JOIN accounting_journals j ON j.id = l.journal_id
          WHERE l.account_id = ANY($accountIds::uuid[])
            AND j.entry_date >= $historyStart AND j.entry_date <= $asOf
            AND j.source_type IN ('pos_sale', 'pos_sale_return', 'operating_expense')
          GROUP BY j.source_type
        `, { bind: { accountIds, historyStart, asOf }, type: QueryTypes.SELECT }),
        cashFlowModels.AccountingOpenItem.findAll({
          where: { status: { [Op.in]: ['open', 'partial'] } },
          attributes: ['id', 'kind', 'reference', 'dueDate', 'total', 'settledAmount']
        })
      ]);
      const openingBalance = toCents(balanceRows[0]?.balance ?? 0);
      const historyByType = new Map(historyRows.map((row) => [row.sourceType, row]));
      const averageDailySales = toCents(historyByType.get('pos_sale')?.inflow ?? 0) / 90;
      const averageDailyRefunds = toCents(historyByType.get('pos_sale_return')?.outflow ?? 0) / 90;
      const averageDailyOperatingExpenses = toCents(historyByType.get('operating_expense')?.outflow ?? 0) / 90;
      const buckets = Array.from({ length: Math.ceil(horizonDays / 7) }, (_, index) => {
        const from = addDays(asOf, index * 7);
        const dayCount = Math.min(7, horizonDays - index * 7);
        return {
          from,
          to: addDays(asOf, index * 7 + dayCount - 1),
          receivables: 0,
          payables: 0,
          estimatedSalesInflow: Math.round(averageDailySales * dayCount),
          estimatedRefundOutflow: Math.round(averageDailyRefunds * dayCount),
          estimatedOperatingOutflow: Math.round(averageDailyOperatingExpenses * dayCount),
          openingBalance: 0,
          closingBalance: 0,
          itemCount: 0
        };
      });
      for (const item of openItems) {
        const outstanding = Math.max(0, toCents(item.total) - toCents(item.settledAmount));
        if (!outstanding) continue;
        const dueDate = item.dueDate && item.dueDate > asOf ? item.dueDate : asOf;
        const dayOffset = Math.floor(
          (Date.parse(`${dueDate}T00:00:00.000Z`) - Date.parse(`${asOf}T00:00:00.000Z`)) / 86400000
        );
        if (dayOffset < 0 || dayOffset >= horizonDays) continue;
        const bucket = buckets[Math.floor(dayOffset / 7)];
        bucket[item.kind === 'receivable' ? 'receivables' : 'payables'] += outstanding;
        bucket.itemCount += 1;
      }
      let closingBalance = openingBalance;
      for (const bucket of buckets) {
        bucket.openingBalance = closingBalance;
        const inflow = bucket.receivables + bucket.estimatedSalesInflow;
        const outflow = bucket.payables + bucket.estimatedRefundOutflow + bucket.estimatedOperatingOutflow;
        closingBalance += inflow - outflow;
        bucket.totalInflow = fromCents(inflow);
        bucket.totalOutflow = fromCents(outflow);
        bucket.openingBalance = fromCents(bucket.openingBalance);
        bucket.closingBalance = fromCents(closingBalance);
        for (const field of [
          'receivables', 'payables', 'estimatedSalesInflow',
          'estimatedRefundOutflow', 'estimatedOperatingOutflow'
        ]) bucket[field] = fromCents(bucket[field]);
      }
      return {
        asOf,
        horizonDays,
        openingBalance: fromCents(openingBalance),
        projectedEndingBalance: fromCents(closingBalance),
        assumptions: {
          historicalWindowDays: 90,
          dailySalesBaseline: fromCents(Math.round(averageDailySales)),
          dailyRefundBaseline: fromCents(Math.round(averageDailyRefunds)),
          dailyOperatingExpenseBaseline: fromCents(Math.round(averageDailyOperatingExpenses)),
          forecastMethod: '90-day average for sales, refunds, and operating expenses; outstanding receivables/payables projected at due date'
        },
        buckets
      };
    },

    async simulateFinancialScenario({
      asOf = new Date().toISOString().slice(0, 10),
      horizonDays = 90,
      salesChangePercent = 0,
      priceChangePercent = 0,
      expenseChangePercent = 0
    } = {}) {
      for (const [label, value] of [
        ['salesChangePercent', salesChangePercent],
        ['priceChangePercent', priceChangePercent],
        ['expenseChangePercent', expenseChangePercent]
      ]) {
        if (!Number.isFinite(value) || value < -100 || value > 500) {
          throw new AppError(400, 'INVALID_FINANCIAL_SCENARIO', `${label} harus berada antara -100 dan 500 persen`);
        }
      }
      const cashForecast = await this.forecastCashFlow({ asOf, horizonDays });
      const income = await this.report('income-statement', { from: addDays(asOf, -89), to: asOf });
      const volumeFactor = 1 + salesChangePercent / 100;
      const priceFactor = 1 + priceChangePercent / 100;
      const expenseFactor = 1 + expenseChangePercent / 100;
      const scenarioCashEnding = cashForecast.buckets.reduce((balance, bucket) => {
        const salesInflow = Math.round(toCents(bucket.estimatedSalesInflow) * volumeFactor * priceFactor);
        const operatingOutflow = Math.round(toCents(bucket.estimatedOperatingOutflow) * volumeFactor * expenseFactor);
        return balance + toCents(bucket.receivables) + salesInflow -
          toCents(bucket.payables) - toCents(bucket.estimatedRefundOutflow) - operatingOutflow;
      }, toCents(cashForecast.openingBalance));
      const baselineRevenue = toCents(income.revenue) * horizonDays / 90;
      const baselineExpenses = toCents(income.expenses) * horizonDays / 90;
      const scenarioRevenue = baselineRevenue * volumeFactor * priceFactor;
      const scenarioExpenses = baselineExpenses * volumeFactor * expenseFactor;
      const baselineProfit = Math.round(baselineRevenue - baselineExpenses);
      const scenarioProfit = Math.round(scenarioRevenue - scenarioExpenses);
      return {
        asOf,
        horizonDays,
        parameters: { salesChangePercent, priceChangePercent, expenseChangePercent },
        baseline: {
          projectedEndingCash: cashForecast.projectedEndingBalance,
          projectedProfit: fromCents(baselineProfit)
        },
        scenario: {
          projectedEndingCash: fromCents(scenarioCashEnding),
          projectedProfit: fromCents(scenarioProfit)
        },
        impact: {
          endingCashChange: fromCents(scenarioCashEnding - toCents(cashForecast.projectedEndingBalance)),
          profitChange: fromCents(scenarioProfit - baselineProfit)
        },
        assumptions: {
          historicalWindowDays: 90,
          salesChangeAffectsVolume: true,
          priceChangeAffectsRevenueOnly: true,
          expenseChangeAffectsAllHistoricalExpenses: true,
          forecastMethod: 'Baseline uses 90-day accounting results and cash movements; open receivables/payables stay unchanged'
        }
      };
    },

    async dashboard(range) {
      const [income, balances] = await Promise.all([
        this.report('income-statement', range),
        reportEntries({ ...range, cumulative: true }).then(summarize)
      ]);
      const mappings = await getMappings();
      const balanceFor = (code) => balances.find((row) => row.code === code)?.balance ?? '0.00';
      const bankAccountCodes = [...new Set(
        Object.entries(mappings.paymentMethods)
          .filter(([method]) => method !== 'cash')
          .map(([, code]) => code)
      )];
      return {
        from: range.from,
        to: range.to,
        revenue: income.revenue,
        expenses: income.expenses,
        netProfit: income.netProfit,
        cash: balanceFor(mappings.paymentMethods.cash),
        bank: fromCents(bankAccountCodes.reduce((sum, code) => sum + toCents(balanceFor(code)), 0)),
        receivables: balanceFor(mappings.receivables),
        payables: balanceFor(mappings.payables)
      };
    }
  };
  return accountingService;
}

const defaultAccountingService = createAccountingService();
export const postSaleJournal = (...args) => defaultAccountingService.postSaleJournal(...args);
export const postGiftCardIssueJournal = (...args) => defaultAccountingService.postGiftCardIssueJournal(...args);
export const postSaleReturnJournal = (...args) => defaultAccountingService.postSaleReturnJournal(...args);
export const postPurchaseJournal = (...args) => defaultAccountingService.postPurchaseJournal(...args);
export const postPurchaseReceiptJournal = (...args) => defaultAccountingService.postPurchaseReceiptJournal(...args);
export const postScheduledDepreciations = (...args) => defaultAccountingService.postScheduledDepreciations(...args);
export const postInventoryLossJournal = (...args) => defaultAccountingService.postInventoryLossJournal(...args);
export const postInventoryAdjustmentJournal = (...args) => defaultAccountingService.postInventoryAdjustmentJournal(...args);
export const getPosAccountingSettings = (...args) => defaultAccountingService.getPosSettings(...args);
export const accountingService = defaultAccountingService;
