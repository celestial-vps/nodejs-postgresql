import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { computePph23, PPH23_CATEGORIES, taxPeriodOf } from '../utils/pph23.js';
import { TaxWithholdingRepository } from '../repositories/tax-withholding-repository.js';
import { assertCustomerCreditAvailable } from './customer-credit-service.js';
import { storeOperationsService } from './store-operations-service.js';
import { AccountingRepository } from '../repositories/accounting-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { AccountingDataRepository } from '../repositories/accounting-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new AccountingDataRepository();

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
  pph23Payable: '2130',
  taxRate: '0',
  paymentMethods: { cash: '1000', bank_transfer: '1010', card: '1010', qris: '1010', edc: '1010' }
};

const toCents = (amount) => Math.round(Number(amount) * 100);
const fromCents = (amount) => (amount / 100).toFixed(2);
const amountForQuantity = (unitCost, quantity) => Math.round(toCents(unitCost) * Number(quantity));
const rangeWhere = (from, to) => (dataRepository.rangeWhereCondition(from, to));
const JOURNAL_REVERSAL_SOURCE = 'journal_reversal';
/** Journals entered by people; null is a journal posted directly through POST /accounting/journals. */
const REVERSIBLE_JOURNAL_SOURCES = new Set([null, 'manual', 'recurring_journal']);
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
  db,
  storeOperations = storeOperationsService,
  cashFlowModels = AccountingDataRepository.cashFlowModelsDefaults,
  taxWithholdings = new TaxWithholdingRepository()
} = {}) {
  const sqlRepository = new AccountingRepository(db);
  async function getMappings(transaction) {
    const row = await dataRepository.getMappingsAccountingSettingFindByPk(cashFlowModels, transaction);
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
    const closed = await dataRepository.ensureOpenPeriodAccountingPeriodFindOne(entryDate, transaction);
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
    const row = await sqlRepository.findJournalSourceBranch(sourceType, sourceId, transaction);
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
      const [rateRow] = await sqlRepository.statementAccountingFxRates({ currencyCode: normalizedCurrency, entryDate }, transaction);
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
    const accounts = await dataRepository.createEntryAccountingAccountFindAll(accountIds, transaction);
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

    const journal = await dataRepository.createEntryAccountingJournalCreate(entryDate, description, sourceType, sourceId, journalBranchId, normalizedCurrency, rate, createdBy, transaction);
    await dataRepository.createEntryAccountingJournalLineBulkCreate(lines, journal, fromCents, toCents, rate, transaction);
    return journal.id;
  }

  async function findActiveAccountByCode(code, transaction) {
    const account = await dataRepository.findActiveAccountByCodeAccountingAccountFindOne(code, transaction);
    if (!account) throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', `Akun ${code} tidak tersedia atau tidak aktif`);
    return account;
  }

  async function findJournal(id, transaction) {
    const entry = await dataRepository.findJournalAccountingJournalFindByPk(id, transaction);
    return mapEntry(entry);
  }

  async function reportEntries({ from, to, cumulative = false }) {
    const where = dataRepository.reportEntriesCondition(cumulative, to, rangeWhere, from);
    return dataRepository.reportEntriesAccountingJournalFindAll(where);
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
      return dataRepository.listAccountsAccountingAccountFindAll();
    },

    async createAccount(input) {
      return dataRepository.createAccountAccountingAccountCreate(input);
    },

    async updateAccount(id, input) {
      return new TransactionManager(db).run(async (transaction) => {
        const account = await dataRepository.updateAccountAccountingAccountFindByPk(id, transaction);
        if (!account) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Akun tidak ditemukan');
        if (input.active === false && account.active) {
          const [lineCount, mappings] = await Promise.all([
            dataRepository.updateAccountAccountingJournalLineCount(id, transaction),
            getMappings(transaction)
          ]);
          const codes = Object.entries(mappings).flatMap(([key, value]) =>
            key === 'paymentMethods' ? Object.values(value) : [value]
          );
          if (lineCount || codes.includes(account.code)) {
            throw new AppError(409, 'ACCOUNT_IN_USE', 'Akun yang sudah dipakai jurnal atau pemetaan tidak dapat dinonaktifkan');
          }
        }
        await records.update(account, input, { transaction });
        return account;
      });
    },

    async listJournals({ from, to }, branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const entries = await dataRepository.listJournalsAccountingJournalFindAll(rangeWhere, from, to, branchIds);
      const mapped = entries.map(mapEntry);
      if (!mapped.length) return mapped;
      // A reversal may fall outside the requested range, so look it up by the reversed journal id.
      const reversals = await dataRepository.listJournalsAccountingJournalFindAll2(JOURNAL_REVERSAL_SOURCE, mapped);
      const reversalBySource = new Map(reversals.map((row) => [row.sourceId, row]));
      return mapped.map((entry) => {
        const reversal = reversalBySource.get(entry.id);
        return {
          ...entry,
          reversible: entry.sourceType !== JOURNAL_REVERSAL_SOURCE && REVERSIBLE_JOURNAL_SOURCES.has(entry.sourceType ?? null),
          reversedByJournalId: reversal?.id ?? null,
          reversedOn: reversal?.entryDate ?? null
        };
      });
    },

    async createJournal(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return new TransactionManager(db).run(async (transaction) => {
        const id = await createEntry({ ...input, branchId, createdBy: userId }, transaction);
        const entry = await dataRepository.createJournalAccountingJournalFindByPk(id, transaction);
        return mapEntry(entry);
      });
    },

    /**
     * Posts a journal that mirrors a manual journal (debit and credit swapped) so its effect nets to zero.
     * Journals created by other modules (POS, payroll, assets, ...) are reversed through those modules,
     * otherwise their subledgers would no longer match the ledger.
     */
    async reverseJournal(id, { entryDate, reason }, userId, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const original = await dataRepository.reverseJournalAccountingJournalFindByPk2(id, transaction);
        if (!original || (Array.isArray(branchIds) && original.branchId &&
            !branchIds.some((branchId) => String(branchId).toLowerCase() === String(original.branchId).toLowerCase()))) {
          throw new AppError(404, 'JOURNAL_NOT_FOUND', 'Jurnal tidak ditemukan');
        }
        if (Array.isArray(branchIds) && !original.branchId) {
          throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Jurnal tanpa cabang hanya dapat dibalik oleh akun dengan akses semua cabang');
        }
        if (original.sourceType === JOURNAL_REVERSAL_SOURCE) {
          throw new AppError(409, 'JOURNAL_IS_REVERSAL', 'Jurnal pembalik tidak dapat dibalik lagi; buat jurnal baru bila perlu');
        }
        if (!REVERSIBLE_JOURNAL_SOURCES.has(original.sourceType ?? null)) {
          throw new AppError(409, 'JOURNAL_NOT_REVERSIBLE', 'Jurnal otomatis harus dibatalkan melalui modul asalnya agar data pendukungnya tetap sesuai');
        }
        if (entryDate < original.entryDate) {
          throw new AppError(400, 'REVERSAL_DATE_BEFORE_ORIGINAL', 'Tanggal jurnal pembalik tidak boleh sebelum tanggal jurnal asal');
        }
        const existing = await dataRepository.reverseJournalAccountingJournalFindOne(JOURNAL_REVERSAL_SOURCE, original, transaction);
        if (existing) throw new AppError(409, 'JOURNAL_ALREADY_REVERSED', 'Jurnal ini sudah dibalik');

        const lines = (original.lines ?? []).map((line) => {
          const currencyDebit = toCents(line.currencyDebit ?? line.debit);
          const currencyCredit = toCents(line.currencyCredit ?? line.credit);
          // Revaluation lines carry only a functional-currency amount; mirror that amount directly.
          if (currencyDebit === 0 && currencyCredit === 0) {
            return { accountId: line.accountId, description: line.description, debit: '0.00', credit: '0.00',
              baseDebit: line.credit, baseCredit: line.debit, revaluationCurrency: line.revaluationCurrency };
          }
          return { accountId: line.accountId, description: line.description,
            debit: fromCents(currencyCredit), credit: fromCents(currencyDebit), revaluationCurrency: line.revaluationCurrency };
        });
        const description = `Pembalik: ${original.description} | Alasan: ${reason}`.slice(0, 500);
        let reversalId;
        try {
          reversalId = await createEntry({
            entryDate, description, sourceType: JOURNAL_REVERSAL_SOURCE, sourceId: original.id,
            branchId: original.branchId, createdBy: userId,
            currencyCode: original.currencyCode, exchangeRate: Number(original.exchangeRate), lines
          }, transaction);
        } catch (error) {
          if (error?.name === 'SequelizeUniqueConstraintError') {
            throw new AppError(409, 'JOURNAL_ALREADY_REVERSED', 'Jurnal ini sudah dibalik');
          }
          throw error;
        }
        return mapEntry(await findJournal(reversalId, transaction));
      });
    },

    async listUnpostedJournalDrafts(branchIds = null) {
      if (Array.isArray(branchIds) && !branchIds.length) return [];
      const drafts = await sqlRepository.listUnpostedJournalDrafts2({ branchIds });
      if (!drafts.length) return [];
      const lines = await sqlRepository.listUnpostedJournalDrafts({ draftIds: drafts.map((draft) => draft.id) });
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
      return new TransactionManager(db).run(async (transaction) => {
        const accountIds = [...new Set(input.lines.map((line) => line.accountId))];
        const accounts = await dataRepository.createJournalDraftAccountingAccountFindAll(accountIds, transaction);
        if (accounts.length !== accountIds.length) {
          throw new AppError(400, 'INVALID_ACCOUNT', 'Satu atau lebih akun tidak ditemukan atau tidak aktif');
        }
        const [draft] = await sqlRepository.statementInsertAccountingJournalDrafts({
            branchId, entryDate: input.entryDate, description: input.description,
            currencyCode: String(input.currencyCode ?? 'IDR').toUpperCase(),
            exchangeRate: input.exchangeRate ?? null, createdBy: userId
          }, transaction);
        await sqlRepository.statementInsertAccountingJournalDraftLines({ draftId: draft.id, lines: JSON.stringify(input.lines.map((line, position) => ({
            account_id: line.accountId, description: line.description ?? null,
            debit: line.debit, credit: line.credit, position
          }))) }, transaction);
        return {
          id: draft.id, branchId, entryDate: input.entryDate, description: input.description,
          currencyCode: String(input.currencyCode ?? 'IDR').toUpperCase(),
          exchangeRate: input.exchangeRate ?? null, status: 'draft', createdBy: userId,
          lines: input.lines
        };
      });
    },

    async postJournalDraft(draftId, userId, branchIds = null) {
      return new TransactionManager(db).run(async (transaction) => {
        const [draft] = await sqlRepository.postJournalDraftAccountingJournalDrafts({ draftId }, transaction);
        if (!draft || (Array.isArray(branchIds) && !branchIds.some((id) =>
          String(id).toLowerCase() === String(draft.branch_id ?? '').toLowerCase()))) {
          throw new AppError(404, 'JOURNAL_DRAFT_NOT_FOUND', 'Draft jurnal tidak ditemukan');
        }
        if (draft.status !== 'draft') throw new AppError(409, 'JOURNAL_DRAFT_ALREADY_POSTED', 'Draft jurnal sudah diposting');
        const lines = await sqlRepository.postJournalDraftAccountingJournalDraftLines({ draftId }, transaction);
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
        await sqlRepository.postJournalDraftUpdateAccountingJournalDrafts({ journalId, draftId }, transaction);
        return findJournal(journalId, transaction);
      });
    },

    async getSettings() {
      return getMappings();
    },

    async listFxRates(currencyCode) {
      const functionalCurrency = (await getMappings()).functionalCurrency;
      return sqlRepository.functionalCurrency({ currencyCode: currencyCode ?? null }).then((rates) => ({ functionalCurrency, data: rates }));
    },

    async saveFxRate(input, actorId) {
      const functionalCurrency = (await getMappings()).functionalCurrency;
      const currencyCode = String(input.currencyCode).toUpperCase();
      if (currencyCode === functionalCurrency) {
        throw new AppError(400, 'FX_RATE_NOT_REQUIRED', 'Kurs mata uang fungsional selalu 1');
      }
      const [rate] = await sqlRepository.statementInsertAccountingFxRates({
            id: randomUUID(),
            currencyCode,
            effectiveDate: input.effectiveDate,
            rate: input.functionalUnitsPerUnit,
            source: input.source,
            actorId
          });
      return rate;
    },

    async revalueForeignCurrency(input, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        await sqlRepository.revalueForeignCurrencyQuery({ scope: 'accounting-fx-revaluation', asOf: input.asOf }, transaction);
        const [existing] = await sqlRepository.revalueForeignCurrencyAccountingFxRevaluationRuns({ asOf: input.asOf }, transaction);
        if (existing) {
          const mappings = await getMappings(transaction);
          const [count] = await sqlRepository.statementAccountingJournalLines({ journalId: existing.journalId }, transaction);
          return {
            ...existing,
            functionalCurrency: mappings.functionalCurrency,
            adjustedAccounts: count?.total ?? 0,
            status: 'already_revalued'
          };
        }

        const mappings = await getMappings(transaction);
        const [accounts] = await Promise.all(dataRepository.revalueForeignCurrencyCondition(input, transaction));
        const accountById = new Map(accounts.map((account) => [account.id, account]));
        if (accountById.size !== 2 ||
            accountById.get(input.gainAccountId)?.type !== 'revenue' ||
            accountById.get(input.lossAccountId)?.type !== 'expense') {
          throw new AppError(400, 'INVALID_FX_REVALUATION_ACCOUNTS', 'Pilih akun pendapatan selisih kurs dan beban selisih kurs yang aktif');
        }

        const exposures = await sqlRepository.statementAccountingJournalLines2({ asOf: input.asOf, functionalCurrency: mappings.functionalCurrency }, transaction);
        if (!exposures.length) {
          throw new AppError(409, 'NO_FX_EXPOSURES', 'Tidak ada saldo mata uang asing untuk direvaluasi');
        }

        const ratesByCurrency = new Map();
        for (const currencyCode of [...new Set(exposures.map((row) => row.currencyCode))]) {
          const [rateRow] = await sqlRepository.statementAccountingFxRates2({ currencyCode, asOf: input.asOf }, transaction);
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
        await sqlRepository.statementInsertAccountingFxRevaluationRuns({
              id: runId,
              asOf: input.asOf,
              journalId,
              rates: JSON.stringify(Object.fromEntries(ratesByCurrency)),
              actorId
            }, transaction);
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
        const [journalCount] = await sqlRepository.statementAccountingJournals();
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
        next.pph23Payable,
        ...Object.values(next.paymentMethods)
      ])];
      const accounts = await dataRepository.updateSettingsAccountingAccountFindAll(codes);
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
        staffTipsLiability: 'liability',
        pph23Payable: 'liability'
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
      const [row] = await dataRepository.updateSettingsAccountingSettingFindOrCreate(next);
      await records.update(row, {
        mappings: next,
        functionalCurrency: next.functionalCurrency
      });
      return next;
    },

    async createOpeningBalance(input, userId, branchIds = null) {
      const branchId = resolveJournalBranchId(input.branchId, branchIds);
      return new TransactionManager(db).run(async (transaction) => {
        const duplicate = await dataRepository.createOpeningBalanceAccountingJournalFindOne2(input, transaction);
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
      return new TransactionManager(db).run(async (transaction) => {
        const mappings = await getMappings(transaction);
        const paymentCode = mappings.paymentMethods[input.paymentMethod];
        const paymentAccount = await findActiveAccountByCode(paymentCode, transaction);
        const counterpart = await dataRepository.createCashTransactionAccountingAccountFindByPk2(input, transaction);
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
      return new TransactionManager(db).run(async (transaction) => {
        const mappings = await getMappings(transaction);
        const expenseAccount = input.accountId
          ? await dataRepository.createExpenseAccountingAccountFindByPk3(input, transaction)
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
      const items = await dataRepository.listOpenItemsAccountingOpenItemFindAll(kind);
      return items.map(mapOpenItem);
    },

    async receivablesAging(asOf = new Date().toISOString().slice(0, 10)) {
      const items = await dataRepository.receivablesAgingAccountingOpenItemFindAll();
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
      return new TransactionManager(db).run(async (transaction) => {
        const item = await dataRepository.recordReceivableFollowUpAccountingOpenItemFindByPk(openItemId, transaction);
        if (!item || item.kind !== 'receivable') {
          throw new AppError(404, 'RECEIVABLE_NOT_FOUND', 'Tagihan piutang tidak ditemukan');
        }
        if (item.status === 'paid') {
          throw new AppError(409, 'RECEIVABLE_ALREADY_PAID', 'Tagihan lunas tidak memerlukan tindak lanjut');
        }
        const followUp = await dataRepository.recordReceivableFollowUpAccountingReceivableFollowUpCreate(item, input, userId, transaction);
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
      return new TransactionManager(db).run(async (transaction) => {
        const customer = await dataRepository.createReceivableCustomerFindByPk(input, transaction);
        if (!customer?.active) throw new AppError(400, 'INVALID_CUSTOMER', 'Pelanggan tidak ditemukan atau tidak aktif');
        const total = toCents(input.total);
        const tax = toCents(input.taxAmount ?? 0);
        if (tax > total) throw new AppError(400, 'INVALID_INVOICE_TAX', 'Pajak tidak boleh melebihi nilai tagihan');
        await assertCustomerCreditAvailable(customer, fromCents(total), transaction);
        const mappings = await getMappings(transaction);
        const receivables = await findActiveAccountByCode(mappings.receivables, transaction);
        const revenue = await findActiveAccountByCode(mappings.salesRevenue, transaction);
        const taxAccount = await findActiveAccountByCode(mappings.taxPayable, transaction);
        const item = await dataRepository.createReceivableAccountingOpenItemCreate(customer, input, addDays, fromCents, total, userId, transaction);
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
        const created = await dataRepository.createReceivableAccountingOpenItemFindByPk2(item, transaction);
        return mapOpenItem(created);
      });
    },

    async settleOpenItem(id, input, userId) {
      return new TransactionManager(db).run(async (transaction) => {
        const item = await dataRepository.settleOpenItemAccountingOpenItemFindByPk3(id, transaction);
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
        // PPh 23: the invoice is settled at the gross amount; the vendor receives the net amount and the
        // withheld part is owed to the state on the vendor's behalf.
        let withholding = null;
        if (input.withholding) {
          if (item.kind !== 'payable' || !item.vendorId) {
            throw new AppError(400, 'WITHHOLDING_REQUIRES_PAYABLE', 'PPh 23 hanya dapat dipotong saat membayar tagihan pemasok');
          }
          const vendor = await dataRepository.settleOpenItemVendorFindByPk(item, transaction);
          if (!vendor) throw new AppError(404, 'VENDOR_NOT_FOUND', 'Pemasok tagihan tidak ditemukan');
          const baseCents = toCents(input.withholding.baseAmount ?? input.amount);
          if (baseCents > amount) {
            throw new AppError(400, 'PPH23_BASE_EXCEEDS_PAYMENT', 'DPP PPh 23 tidak boleh melebihi pembayaran (DPP tidak termasuk PPN)');
          }
          const taxId = vendor.npwp || vendor.nik || null;
          const computed = computePph23({ category: input.withholding.category, baseCents, hasTaxId: Boolean(taxId) });
          if (computed.amountCents >= amount) {
            throw new AppError(400, 'PPH23_EXCEEDS_PAYMENT', 'PPh 23 yang dipotong harus lebih kecil dari pembayaran');
          }
          withholding = { ...computed, baseCents, vendor, taxId };
        }
        const withheldText = withholding ? fromCents(withholding.amountCents) : null;
        const lines = item.kind === 'receivable'
          ? [
              { accountId: paymentAccount.id, debit: amountText, credit: '0.00' },
              { accountId: balanceAccount.id, debit: '0.00', credit: amountText }
            ]
          : withholding
            ? [
                { accountId: balanceAccount.id, debit: amountText, credit: '0.00' },
                { accountId: paymentAccount.id, debit: '0.00', credit: fromCents(amount - withholding.amountCents) },
                {
                  accountId: (await findActiveAccountByCode(mappings.pph23Payable, transaction)).id,
                  description: `PPh 23 ${withholding.rate}%`,
                  debit: '0.00',
                  credit: withheldText
                }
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
        await dataRepository.settleOpenItemAccountingOpenItemPaymentCreate(paymentId, item, input, amountText, journalId, userId, transaction);
        await records.update(item, {
          settledAmount: fromCents(settledAmount),
          status: settledAmount === toCents(item.total) ? 'paid' : 'partial'
        }, { transaction });
        let withholdingRecord = null;
        if (withholding) {
          withholdingRecord = {
            id: randomUUID(),
            taxType: 'pph23',
            category: input.withholding.category,
            objectCode: input.withholding.objectCode || null,
            baseAmount: fromCents(withholding.baseCents),
            rate: withholding.rate,
            amount: withheldText,
            netPaid: fromCents(amount - withholding.amountCents),
            withoutTaxId: withholding.withoutTaxId,
            taxPeriod: taxPeriodOf(input.paidAt)
          };
          await taxWithholdings.create({
            id: withholdingRecord.id,
            taxType: 'pph23',
            openItemPaymentId: paymentId,
            openItemId: item.id,
            vendorId: withholding.vendor.id,
            category: withholdingRecord.category,
            objectCode: withholdingRecord.objectCode,
            baseAmount: withholdingRecord.baseAmount,
            rate: withholdingRecord.rate,
            amount: withholdingRecord.amount,
            vendorNpwp: withholding.taxId,
            vendorNitku: withholding.vendor.nitku ?? null,
            vendorTaxName: withholding.vendor.taxName || withholding.vendor.name,
            withoutTaxId: withholding.withoutTaxId,
            taxPeriod: withholdingRecord.taxPeriod,
            withheldAt: input.paidAt,
            journalId,
            createdBy: userId
          }, transaction);
        }
        return {
          id: item.id,
          settledAmount: fromCents(settledAmount),
          outstandingAmount: fromCents(toCents(item.total) - settledAmount),
          status: item.status,
          ...(withholdingRecord ? { withholding: withholdingRecord } : {})
        };
      });
    },

    /** Withholdings of one tax period (masa pajak), for preparing bukti potong in e-Bupot. */
    async listTaxWithholdings({ period, vendorId }) {
      const rows = await taxWithholdings.listByPeriod({ taxType: 'pph23', period, vendorId });
      const totalCents = rows.reduce((sum, row) => sum + toCents(row.amount), 0);
      return {
        period,
        categories: Object.entries(PPH23_CATEGORIES).map(([key, value]) => ({ key, ...value })),
        summary: {
          count: rows.length,
          baseAmount: fromCents(rows.reduce((sum, row) => sum + toCents(row.baseAmount), 0)),
          amount: fromCents(totalCents),
          withoutCertificate: rows.filter((row) => !row.certificateNumber).length
        },
        data: rows
      };
    },

    async setWithholdingCertificate(id, certificateNumber) {
      const updated = await taxWithholdings.setCertificateNumber(id, certificateNumber?.trim() || null);
      if (!updated) throw new AppError(404, 'WITHHOLDING_NOT_FOUND', 'Data pemotongan PPh 23 tidak ditemukan');
      return updated;
    },

    async listParties(kind) {
      const rows = await dataRepository.listPartiesModelFindAll(kind);
      return rows.map(({ id, name }) => ({ id, name }));
    },

    async listAssets() {
      const equipment = await dataRepository.listAssetsEquipmentFindAll();
      const equipmentIds = equipment.map((record) => record.id);
      const acquisitionJournals = equipmentIds.length
        ? await dataRepository.listAssetsAccountingJournalFindAll(equipmentIds)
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
      return new TransactionManager(db).run(async (transaction) => {
        const equipment = await dataRepository.capitalizeAssetEquipmentFindByPk(equipmentId, transaction);
        if (!equipment || !equipment.active || equipment.status === 'disposed') {
          throw new AppError(404, 'FIXED_ASSET_NOT_FOUND', 'Aset aktif tidak ditemukan');
        }
        if (!equipment.purchaseDate || toCents(equipment.purchaseCost) <= 0) {
          throw new AppError(400, 'INVALID_FIXED_ASSET', 'Tanggal pembelian dan harga perolehan aset diperlukan');
        }
        if (input.entryDate < equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_ASSET_ACQUISITION_DATE', 'Tanggal jurnal tidak boleh sebelum tanggal pembelian aset');
        }
        const existing = await dataRepository.capitalizeAssetAccountingJournalFindOne3(equipment, transaction);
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
      return new TransactionManager(db).run(async (transaction) => {
        const equipment = await dataRepository.configureAssetEquipmentFindByPk2(equipmentId, transaction);
        if (!equipment || !equipment.active || equipment.status === 'disposed' || !equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_FIXED_ASSET', 'Aset aktif dengan tanggal pembelian diperlukan untuk penyusutan');
        }
        const acquisition = await dataRepository.configureAssetAccountingJournalFindOne4(equipmentId, transaction);
        if (!acquisition) {
          throw new AppError(409, 'ASSET_NOT_CAPITALIZED', 'Catat perolehan aset sebelum membuat jadwal penyusutan');
        }
        if (input.startDate < equipment.purchaseDate) {
          throw new AppError(400, 'INVALID_DEPRECIATION_START', 'Tanggal mulai penyusutan tidak boleh sebelum tanggal pembelian');
        }
        if (toCents(input.residualValue) > toCents(equipment.purchaseCost)) {
          throw new AppError(400, 'INVALID_RESIDUAL_VALUE', 'Nilai residu tidak boleh melebihi harga perolehan');
        }
        const schedule = await dataRepository.configureAssetAccountingAssetScheduleFindOne(equipmentId, transaction);
        if (schedule) {
          const depreciationCount = await dataRepository.configureAssetAccountingAssetDepreciationCount(schedule, transaction);
          if (depreciationCount) {
            throw new AppError(409, 'ASSET_ALREADY_DEPRECIATED', 'Jadwal tidak dapat diubah setelah penyusutan diposting');
          }
          await records.update(schedule, input, { transaction });
          return schedule;
        }
        return dataRepository.configureAssetAccountingAssetScheduleCreate(equipmentId, input, transaction);
      });
    },

    async postAssetDepreciation(equipmentId, input, userId) {
      return new TransactionManager(db).run(async (transaction) => {
        const schedule = await dataRepository.postAssetDepreciationAccountingAssetScheduleFindOne2(equipmentId, transaction);
        if (!schedule || !schedule.equipment?.active || schedule.equipment.status === 'disposed') {
          throw new AppError(404, 'ASSET_SCHEDULE_NOT_FOUND', 'Jadwal penyusutan aset aktif tidak ditemukan');
        }
        const periodDate = `${input.periodDate.slice(0, 7)}-01`;
        const startMonth = `${schedule.startDate.slice(0, 7)}-01`;
        const monthNumber = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
        if (monthNumber(periodDate) < monthNumber(startMonth)) {
          throw new AppError(400, 'INVALID_DEPRECIATION_PERIOD', 'Periode penyusutan mendahului tanggal mulai aset');
        }
        const existing = await dataRepository.postAssetDepreciationAccountingAssetDepreciationFindOne(schedule, periodDate, transaction);
        if (existing) throw new AppError(409, 'DEPRECIATION_ALREADY_POSTED', 'Penyusutan untuk periode ini sudah diposting');
        const latest = await dataRepository.postAssetDepreciationAccountingAssetDepreciationFindOne2(schedule, transaction);
        const expectedMonth = latest ? monthNumber(latest.periodDate) + 1 : monthNumber(startMonth);
        if (monthNumber(periodDate) !== expectedMonth) {
          throw new AppError(409, 'DEPRECIATION_PERIOD_GAP', 'Penyusutan harus diposting berurutan setiap bulan');
        }
        const rows = await dataRepository.postAssetDepreciationAccountingAssetDepreciationFindAll(schedule, transaction);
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
        const record = await dataRepository.postAssetDepreciationAccountingAssetDepreciationCreate(depreciationId, schedule, periodDate, fromCents, amount, journalId, userId, transaction);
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
      const schedules = await dataRepository.postScheduledDepreciationsAccountingAssetScheduleFindAll();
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
        const existingRows = await dataRepository.postScheduledDepreciationsAccountingAssetDepreciationFindAll(schedule);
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
      const existing = await dataRepository.postInventoryLossJournalAccountingJournalFindOne(loss, transaction);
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
      const existing = await dataRepository.postInventoryAdjustmentJournalAccountingJournalFindOne(sourceType, eventId, transaction);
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
      const existing = await dataRepository.postSaleJournalAccountingJournalFindOne(sale, transaction);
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
        customer = await dataRepository.postSaleJournalCustomerFindByPk(sale, transaction);
        if (!customer?.active) throw new AppError(409, 'INVALID_CUSTOMER', 'Pelanggan transaksi tempo tidak aktif');
        await assertCustomerCreditAvailable(customer, total, transaction, { requireConfiguredLimit: true });
      }
      if (giftCardAmount > 0 && !mappings.giftCardsLiability) {
        throw new AppError(409, 'UNMAPPED_GIFT_CARD_LIABILITY', 'Akun liabilitas gift card belum dipetakan');
      }
      if (storeCreditAmount > 0 && !mappings.customerStoreCreditLiability) {
        throw new AppError(409, 'UNMAPPED_STORE_CREDIT_LIABILITY', 'Akun liabilitas store credit belum dipetakan');
      }
      const accounts = await dataRepository.postSaleJournalAccountingAccountFindAll(paymentAccount, mixedTenderAccounts, onAccount, mappings, giftCardAmount, storeCreditAmount, toCents, sale, transaction);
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
        await dataRepository.postSaleJournalAccountingOpenItemCreate(customer, sale, entryDate, addDays, fromCents, total, transaction);
      }
      return journal;
    },

    async postGiftCardIssueJournal({ giftCardId, amount, paymentMethod, createdBy }, transaction) {
      const existing = await dataRepository.postGiftCardIssueJournalAccountingJournalFindOne(giftCardId, transaction);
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
      const existing = await dataRepository.postSaleReturnJournalAccountingJournalFindOne(saleReturn, transaction);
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
      const accounts = await dataRepository.postSaleReturnJournalAccountingAccountFindAll(accountCodes, transaction);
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
      const existing = await dataRepository.postPurchaseJournalAccountingJournalFindOne(purchase, transaction);
      if (existing) return existing;
      const mappings = await getMappings(transaction);
      const accounts = await dataRepository.postPurchaseJournalAccountingAccountFindAll(mappings, transaction);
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
      await dataRepository.postPurchaseJournalAccountingOpenItemCreate(purchase, entryDate, fromCents, amount, transaction);
      return journalId;
    },

    async postPurchaseReceiptJournal(receipt, transaction) {
      const sourceType = 'po_receipt';
      const existing = await dataRepository.postPurchaseReceiptJournalAccountingJournalFindOne(sourceType, receipt, transaction);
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
      await dataRepository.postPurchaseReceiptJournalAccountingOpenItemCreate(receipt, reference, description, fromCents, amount, sourceType, transaction);
      return journalId;
    },

    async closePeriod({ startDate, endDate }, userId) {
      return new TransactionManager(db).run(async (transaction) => {
        const existing = await dataRepository.closePeriodAccountingPeriodFindOne(endDate, startDate, transaction);
        if (existing) {
          if (existing.startDate === startDate && existing.endDate === endDate) {
            if (existing.status === 'closed') return existing;
            await storeOperations.assertAccountingPeriodReady({ startDate, endDate, transaction });
            await records.update(existing, { status: 'closed', closedBy: userId, closedAt: new Date() }, { transaction });
            await dataRepository.closePeriodAccountingPeriodEventCreate(existing, userId, transaction);
            return existing;
          }
          throw new AppError(409, 'ACCOUNTING_PERIOD_OVERLAP', 'Periode tutup buku bertumpang tindih dengan periode yang sudah ditutup');
        }
        await storeOperations.assertAccountingPeriodReady({ startDate, endDate, transaction });
        const period = await dataRepository.closePeriodAccountingPeriodCreate(startDate, endDate, userId, transaction);
        await dataRepository.closePeriodAccountingPeriodEventCreate2(period, userId, transaction);
        return period;
      });
    },

    async reopenPeriod(id, reason, userId) {
      return new TransactionManager(db).run(async (transaction) => {
        const period = await dataRepository.reopenPeriodAccountingPeriodFindByPk(id, transaction);
        if (!period) throw new AppError(404, 'ACCOUNTING_PERIOD_NOT_FOUND', 'Periode akuntansi tidak ditemukan');
        if (period.status !== 'closed') {
          throw new AppError(409, 'ACCOUNTING_PERIOD_NOT_CLOSED', 'Hanya periode yang ditutup dapat dibuka kembali');
        }
        const normalizedReason = String(reason ?? '').trim();
        if (!normalizedReason || normalizedReason.length > 500) {
          throw new AppError(400, 'ACCOUNTING_PERIOD_REOPEN_REASON_REQUIRED', 'Alasan pembukaan kembali wajib diisi');
        }
        const reopenedAt = new Date();
        await records.update(period, {
          status: 'open',
          reopenedBy: userId,
          reopenedAt,
          reopenReason: normalizedReason
        }, { transaction });
        await dataRepository.reopenPeriodAccountingPeriodEventCreate3(period, normalizedReason, userId, reopenedAt, transaction);
        return period;
      });
    },

    async listPeriods() {
      return dataRepository.listPeriodsAccountingPeriodFindAll();
    },

    async report(type, range) {
      const supported = [
        'trial-balance', 'income-statement', 'balance-sheet', 'general-ledger',
        'cash-flow', 'inventory', 'receivables', 'payables', 'sales', 'purchases', 'tax'
      ];
      if (!supported.includes(type)) throw new AppError(404, 'REPORT_NOT_FOUND', 'Jenis laporan akuntansi tidak ditemukan');
      if (type === 'inventory') {
        const [products, materials] = await Promise.all([
          dataRepository.reportProductFindAll(),
          dataRepository.reportRawMaterialFindAll()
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
        const paymentAccountCodes = Object.values((await getMappings()).paymentMethods);
        const accounts = await dataRepository.cashFlowAccounts(paymentAccountCodes);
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
      const paymentAccounts = await dataRepository.forecastCashFlowAccountingAccountFindAll(cashFlowModels, mappings);
      if (!paymentAccounts.length) {
        throw new AppError(500, 'ACCOUNTING_CONFIGURATION_ERROR', 'Akun kas/bank untuk metode pembayaran belum tersedia');
      }
      const accountIds = paymentAccounts.map((account) => account.id);
      const historyStart = addDays(asOf, -89);
      const [balanceRows, historyRows, openItems] = await Promise.all([
        sqlRepository.statementAccountingJournalLines3({ accountIds, asOf }),
        sqlRepository.statementAccountingJournalLines4({ accountIds, historyStart, asOf }),
        dataRepository.forecastCashFlowAccountingOpenItemFindAll(cashFlowModels)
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
