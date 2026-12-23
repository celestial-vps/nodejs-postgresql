import { randomUUID } from 'node:crypto';
import { HrisFinanceRepository } from '../repositories/hris-finance-repository.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const cents = (value) => Math.round(Number(value || 0) * 100);
const money = (value) => (value / 100).toFixed(2);
const json = (value) => typeof value === 'string' ? JSON.parse(value) : value;

export function createHrisFinanceService({ db, idGenerator = randomUUID } = {}) {
  const transactionManager = new TransactionManager(db);
  const repository = new HrisFinanceRepository(db);
  function assertEnabled() {
    if (!config.hrPayrollFinanceEnabled) throw new AppError(503, 'HR_PAYROLL_FINANCE_DISABLED', 'Integrasi payroll-keuangan dinonaktifkan melalui konfigurasi');
  }
  async function payroll(runId, transaction) {
    const rows = await repository.json({ runId }, transaction);
    if (!rows.length) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
    return rows;
  }

  async function buildPreview(runId, transaction) {
    assertEnabled();
    const rows = await payroll(runId, transaction);
    const setting = (await repository.setting({}, transaction)) ?? { component_accounts: {}, allocation_rules: {} };
    const accounts = json(setting.component_accounts ?? {});
    const rules = json(setting.allocation_rules ?? {});
    const buckets = new Map();
    const add = (key, account, amount, direction, employee, label) => {
      const normalized = cents(amount);
      if (!normalized) return;
      const allocation = rules[employee.cost_center_code] ?? rules[employee.department] ?? {};
      const resolvedAccount = allocation[label] ?? account;
      const branch = employee.branch_code ?? 'UNASSIGNED';
      const costCenter = employee.cost_center_code ?? employee.department ?? 'UNASSIGNED';
      const groupKey = [key, resolvedAccount, direction, branch, costCenter].join('|');
      const item = buckets.get(groupKey) ?? { component: key, accountCode: resolvedAccount, direction, branchCode: branch, costCenterCode: costCenter, amountCents: 0, employeeCount: 0 };
      item.amountCents += normalized;
      item.employeeCount += 1;
      buckets.set(groupKey, item);
    };
    for (const row of rows) {
      const employee = row;
      add('salary', accounts.salary ?? '6000', row.base_salary, 'debit', employee, 'salary');
      add('allowance', accounts.allowance ?? accounts.salary ?? '6000', row.fixed_allowance, 'debit', employee, 'allowance');
      add('overtime', accounts.overtime ?? '6000', row.overtime_pay, 'debit', employee, 'overtime');
      add('employer_contribution', accounts.employer_contribution ?? '6000', row.bpjs_employer_total, 'debit', employee, 'employer_contribution');
      add('employer_contribution_payable', accounts.employer_contribution_payable ?? '2100', row.bpjs_employer_total, 'credit', employee, 'employer_contribution_payable');
      const withholding = Number(row.pph21) + Number(row.bpjs_health_employee) + Number(row.bpjs_jht_employee) + Number(row.bpjs_jp_employee) + Number(row.other_deduction);
      add('employee_deductions', accounts.employee_deductions ?? '2100', withholding, 'credit', employee, 'employee_deductions');
      add('net_payable', accounts.net_payable ?? '2000', row.net_pay, 'credit', employee, 'net_payable');
    }
    const lines = [...buckets.values()].map((item) => ({ ...item, amount: money(item.amountCents) }));
    const debit = lines.filter((x) => x.direction === 'debit').reduce((sum, x) => sum + cents(x.amount), 0);
    const credit = lines.filter((x) => x.direction === 'credit').reduce((sum, x) => sum + cents(x.amount), 0);
    if (debit !== credit) throw new AppError(409, 'HR_PAYROLL_JOURNAL_UNBALANCED', `Jurnal payroll tidak seimbang: debit ${money(debit)}, kredit ${money(credit)}`);
    return { payrollRunId: runId, payrollMonth: rows[0].payroll_month, employeeCount: rows.length,
      grossTotal: rows[0].gross_total, netTotal: rows[0].net_total, debitTotal: money(debit), creditTotal: money(credit), lines };
  }

  async function audit(runId, actorId, action, reason, snapshot, transaction) {
    await repository.add({ id: idGenerator(), runId, actorId, action, reason: reason ?? null, snapshot: JSON.stringify(snapshot ?? {}) }, transaction);
  }

  return {
    async getSettings() {
      assertEnabled();
      const row = await repository.getSettings();
      return row ?? { component_accounts: {}, allocation_rules: {} };
    },
    async saveSettings(input, actorId) {
      assertEnabled();
      await repository.saveSettings({ accounts: JSON.stringify(input.componentAccounts), rules: JSON.stringify(input.allocationRules), actorId });
      return this.getSettings();
    },
    async preview(runId) { return buildPreview(runId); },
    async list(runId) {
      assertEnabled();
      return repository.listEntries(runId);
    },
    async post(runId, actorId) {
      assertEnabled();
      return transactionManager.run(async (transaction) => {
        const rows = await payroll(runId, transaction);
        if (rows[0].status !== 'approved') throw new AppError(409, 'HR_PAYROLL_NOT_APPROVED', 'Payroll harus disetujui sebelum diposting');
        const period = rows[0].payroll_month;
        const preview = await buildPreview(runId, transaction);
        const prior = await repository.postPayrollFinanceEntries({ runId }, transaction);
        if (prior?.status === 'posted') throw new AppError(409, 'HR_PAYROLL_ALREADY_POSTED', 'Jurnal payroll sudah diposting');
        if (prior?.status === 'reversed') throw new AppError(409, 'HR_PAYROLL_JOURNAL_REVERSED', 'Jurnal payroll yang sudah dibalik tidak dapat diposting ulang; buat payroll koreksi untuk periode terbuka');
        const accounts = await repository.postAccountingAccounts({ codes: [...new Set(preview.lines.map((line) => line.accountCode))] }, transaction);
        const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
        if (accountIds.size !== new Set(preview.lines.map((line) => line.accountCode)).size) throw new AppError(409, 'HR_PAYROLL_ACCOUNT_MAPPING_INVALID', 'Pemetaan COA payroll memiliki akun yang tidak aktif atau tidak ditemukan');
        const closed = await repository.postAccountingPeriods({ date: period }, transaction);
        if (closed) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode akuntansi payroll telah ditutup');
        const journalId = idGenerator();
        await repository.postInsertAccountingJournals({ id: journalId, date: period, description: `Payroll ${period.slice(0,7)}`, sourceId: runId, actorId }, transaction);
        const journalLines = preview.lines.map((line) => ({ id: idGenerator(), journalId, accountId: accountIds.get(line.accountCode), description: `${line.component} · ${line.branchCode} · ${line.costCenterCode}`, debit: line.direction === 'debit' ? line.amount : '0.00', credit: line.direction === 'credit' ? line.amount : '0.00' }));
        for (const line of journalLines) await repository.postInsertAccountingJournalLines(line, transaction);
        const entryId = prior?.id ?? idGenerator();
        await repository.postInsertPayrollFinanceEntries({ id: entryId, runId, journalId, preview: JSON.stringify(preview), actorId }, transaction);
        const liabilities = await repository.postPayrollLines({ runId }, transaction);
        const liabilityRows = [
          ['net_pay', rows[0].net_total], ['pph21', liabilities.pph21], ['bpjs_employee', liabilities.bpjs_employee],
          ['bpjs_employer', liabilities.bpjs_employer], ['other_deduction', liabilities.other_deduction]
        ];
        for (const [liabilityType, amount] of liabilityRows) await repository.postInsertPayrollLiabilitySettlements({ id: idGenerator(), runId, liabilityType, amount: amount ?? 0 }, transaction);
        await audit(runId, actorId, 'posted', null, { journalId, preview }, transaction);
        return { journalId, ...preview, status: 'posted' };
      });
    },
    async reverse(runId, reason, actorId) {
      assertEnabled();
      return transactionManager.run(async (transaction) => {
        const entry = await repository.reversePayrollFinanceEntries({ runId }, transaction);
        if (!entry || entry.status !== 'posted') throw new AppError(409, 'HR_PAYROLL_NOT_POSTED', 'Hanya jurnal payroll terposting yang dapat dibalik');
        const lines = await repository.reverseAccountingJournalLines({ journalId: entry.journal_id }, transaction);
        const reversalId = idGenerator();
        const period = (await payroll(runId, transaction))[0].payroll_month;
        const reversalDate = new Date().toISOString().slice(0, 10);
        const closedPeriod = await repository.periodAccountingPeriods({ date: reversalDate }, transaction);
        if (closedPeriod) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode akuntansi saat ini ditutup; jurnal pembalik tidak dapat dibuat');
        await repository.periodInsertAccountingJournals({ id: reversalId, date: reversalDate, description: `Pembalik payroll ${period.slice(0,7)}: ${reason}`, sourceId: runId, actorId }, transaction);
        for (const line of lines) await repository.periodInsertAccountingJournalLines({ id: idGenerator(), journalId: reversalId, accountId: line.account_id, description: line.description, debit: line.credit, credit: line.debit }, transaction);
        await repository.periodUpdatePayrollFinanceEntries({ reversalId, reason, actorId, id: entry.id }, transaction);
        await audit(runId, actorId, 'reversed', reason, { originalJournalId: entry.journal_id, reversalJournalId: reversalId }, transaction);
        return { status: 'reversed', reversalJournalId: reversalId };
      });
    },
    async reconcile(runId, statementTotal, reference, actorId) {
      assertEnabled();
      const run = await repository.reconcilePayrollRuns({ runId });
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
      const status = cents(statementTotal) === cents(run.net_total) ? 'matched' : 'exception';
        const row = await repository.reconcileInsertPayrollBankReconciliations({ id: idGenerator(), runId, reference: reference ?? null, statementTotal, matchedTotal: run.net_total, status, actorId });
      return row;
    },
    async reconcileBankLines(runId, statementLines, actorId) {
      assertEnabled();
      return transactionManager.run(async (transaction) => {
        const expected = await repository.reconcileBankLinesPayrollLines({ runId }, transaction);
        if (!expected.length) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
        const expectedByEmployee = new Map(expected.map((row) => [row.employee_id, Number(row.net_pay)]));
        const suppliedIds = new Set();
        const details = [];
        for (const item of statementLines) {
          if (!expectedByEmployee.has(item.employeeId)) throw new AppError(400, 'HR_PAYROLL_RECONCILIATION_EMPLOYEE_INVALID', 'Mutasi mencantumkan karyawan yang tidak ada pada payroll');
          if (suppliedIds.has(item.employeeId)) throw new AppError(400, 'HR_PAYROLL_RECONCILIATION_DUPLICATE', 'Karyawan hanya boleh dicantumkan sekali dalam rekonsiliasi');
          suppliedIds.add(item.employeeId);
          const expectedAmount = expectedByEmployee.get(item.employeeId);
          details.push({ ...item, expectedAmount, status: cents(expectedAmount) === cents(item.statementAmount) ? 'matched' : 'exception' });
        }
        if (suppliedIds.size !== expected.length) throw new AppError(400, 'HR_PAYROLL_RECONCILIATION_INCOMPLETE', 'Rekonsiliasi harus mencantumkan pembayaran setiap karyawan');
        const statementTotal = details.reduce((sum, item) => sum + cents(item.statementAmount), 0);
        const matchedTotal = details.filter((item) => item.status === 'matched').reduce((sum, item) => sum + cents(item.statementAmount), 0);
        const status = details.every((item) => item.status === 'matched') ? 'matched' : 'exception';
        const reconciliationId = idGenerator();
        await repository.reconcileBankLinesInsertPayrollBankReconciliations({ id: reconciliationId, runId, statementTotal: money(statementTotal), matchedTotal: money(matchedTotal), status, actorId }, transaction);
        for (const item of details) await repository.reconcileBankLinesInsertPayrollBankReconciliationLines({ id: idGenerator(), reconciliationId, employeeId: item.employeeId, expectedAmount: item.expectedAmount,
            statementAmount: item.statementAmount, reference: item.reference ?? null, status: item.status }, transaction);
        return { id: reconciliationId, runId, statementTotal: money(statementTotal), matchedTotal: money(matchedTotal), status, lines: details };
      });
    },
    async listBankReconciliationLines(reconciliationId) {
      return repository.listBankReconciliationLines({ reconciliationId });
    },
    async setPayment(runId, employeeId, status, reference, note, actorId) {
      assertEnabled();
      return transactionManager.run(async (transaction) => {
      const previous = await repository.setPaymentPayrollPaymentStatus({ runId, employeeId }, transaction);
      const updated = await repository.setPaymentInsertPayrollPaymentStatus({ runId, employeeId, status, reference: reference ?? null, note: note ?? null, actorId }, transaction);
      await repository.setPaymentInsertPayrollPaymentEvents({ id: idGenerator(), runId, employeeId, previousStatus: previous?.status ?? null, status, reference: reference ?? null, note: note ?? null, actorId }, transaction);
      return updated;
      });
    },
    async getAudit(runId) { assertEnabled(); return repository.getAudit({ runId }); },
    async journalReconciliation(runId) {
      assertEnabled();
      const entry = await repository.journalReconciliationPayrollFinanceEntries({ runId });
      if (!entry) throw new AppError(404, 'HR_PAYROLL_JOURNAL_NOT_POSTED', 'Jurnal payroll belum diposting');
      const actual = await repository.journalReconciliationAccountingJournalLines({ journalId: entry.journal_id });
      const preview = json(entry.preview);
      const expected = new Map();
      for (const line of preview.lines ?? []) {
        const item = expected.get(line.accountCode) ?? { account_code: line.accountCode, debit: 0, credit: 0 };
        if (line.direction === 'debit') item.debit += Number(line.amount); else item.credit += Number(line.amount);
        expected.set(line.accountCode, item);
      }
      const codes = new Set([...expected.keys(), ...actual.map((row) => row.account_code)]);
      const lines = [...codes].sort().map((code) => {
        const expectedLine = expected.get(code) ?? { debit: 0, credit: 0 };
        const actualLine = actual.find((row) => row.account_code === code) ?? { debit: 0, credit: 0 };
        return { accountCode: code, expectedDebit: Number(expectedLine.debit.toFixed(2)), actualDebit: Number(actualLine.debit), expectedCredit: Number(expectedLine.credit.toFixed(2)), actualCredit: Number(actualLine.credit) };
      }).map((line) => ({ ...line, matches: Math.abs(line.expectedDebit - line.actualDebit) < 0.01 && Math.abs(line.expectedCredit - line.actualCredit) < 0.01 }));
      return { payrollRunId: runId, payrollMonth: entry.payroll_month, journalId: entry.journal_id, matches: lines.every((line) => line.matches), lines };
    },
    async closePackage(runId) {
      assertEnabled();
      const [run, liabilities, bank, auditRows, finance, payments] = await Promise.all([
        repository.closePackagePayrollRuns({ runId }),
        repository.closePackagePayrollLiabilitySettlements({ runId }),
        this.listReconciliations(runId),
        this.getAudit(runId),
        this.list(runId),
        this.getPayments(runId)
      ]);
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
      const checklist = await repository.closePackagePayrollCloseChecklists({ month: run.payroll_month });
      return { run, finance: finance[0] ?? null, journalReconciliation: await this.journalReconciliation(runId), liabilities, bankReconciliations: bank, audit: auditRows, payments, checklist };
    },
    async getPayments(runId) {
      assertEnabled();
      return repository.getPayments({ runId });
    },
    async listReconciliations(runId) {
      assertEnabled();
      return repository.listReconciliations({ runId });
    },
    async comparePeriods(from, to) {
      assertEnabled();
      return repository.comparePeriods({ from, to });
    },
    async getBudgetActuals(from, to) {
      assertEnabled();
      const [actuals, budgets] = await Promise.all([repository.getBudgetActuals({ from, to }), this.listBudgets(from, to)]);
      return actuals.map((actual) => {
        const budget = budgets.find((item) => item.branch_code === actual.branch_code && item.department === actual.department
          && item.cost_center_code === actual.cost_center_code && item.period_start <= actual.payroll_month && item.period_end >= actual.payroll_month);
        const budgetAmount = budget ? Number(budget.payroll_budget) : null;
        const actualAmount = Number(actual.labor_cost);
        return { ...actual, payroll_budget: budgetAmount, variance: budgetAmount === null ? null : (actualAmount - budgetAmount).toFixed(2),
          variance_percent: !budgetAmount ? null : Number(((actualAmount - budgetAmount) / budgetAmount * 100).toFixed(2)),
          headcount_budget: budget?.headcount_budget ?? null, over_budget: budgetAmount !== null && actualAmount > budgetAmount };
      });
    },
    async listBudgets(from, to) {
      assertEnabled();
      return repository.listBudgets({ from, to });
    },
    async saveBudget(input, actorId) {
      assertEnabled();
      const row = await repository.saveBudget({ id: idGenerator(), ...input, branchCode: input.branchCode || 'UNASSIGNED', costCenterCode: input.costCenterCode || input.department, actorId });
      if (!row) throw new AppError(409, 'HR_WORKFORCE_BUDGET_APPROVED', 'Anggaran yang telah disetujui tidak dapat diubah');
      return row;
    },
    async approveBudget(id, actorId) {
      assertEnabled();
      const row = await repository.approveBudget({ id, actorId });
      if (!row) throw new AppError(404, 'HR_WORKFORCE_BUDGET_NOT_FOUND', 'Anggaran tenaga kerja tidak ditemukan');
      return row;
    },
    async getCloseChecklist(month, actorId) {
      assertEnabled();
      const tasks = [
        { key: 'payroll_approved', label: 'Payroll telah disetujui', complete: false },
        { key: 'journal_posted', label: 'Jurnal payroll telah diposting', complete: false },
        { key: 'bank_reconciled', label: 'Nilai payroll direkonsiliasi dengan bank', complete: false },
        { key: 'deductions_reviewed', label: 'Potongan dan kewajiban ditinjau', complete: false },
        { key: 'payments_updated', label: 'Status pembayaran karyawan diperbarui', complete: false },
      ];
      await repository.getCloseChecklistInsertPayrollCloseChecklists({ id: idGenerator(), month, tasks: JSON.stringify(tasks), actorId });
      return repository.getCloseChecklistPayrollCloseChecklists({ month });
    },
    async updateCloseChecklist(month, taskUpdates, actorId) {
      assertEnabled();
      const existing = await this.getCloseChecklist(month, actorId);
      if (existing.status === 'locked') throw new AppError(409, 'HR_PAYROLL_PERIOD_LOCKED', 'Checklist payroll sudah dikunci');
      const updateMap = new Map(taskUpdates.map((item) => [item.key, item.complete]));
      const tasks = json(existing.tasks).map((task) => updateMap.has(task.key) ? { ...task, complete: updateMap.get(task.key) } : task);
      const status = tasks.every((task) => task.complete) ? 'complete' : 'open';
      await repository.updateCloseChecklist({ tasks: JSON.stringify(tasks), status, month });
      return this.getCloseChecklist(month, actorId);
    },
    async lockCloseChecklist(month, actorId) {
      assertEnabled();
      return transactionManager.run(async (transaction) => {
        const checklist = await repository.lockCloseChecklistPayrollCloseChecklists({ month }, transaction);
        if (!checklist || checklist.status !== 'complete' || !json(checklist.tasks).every((task) => task.complete)) throw new AppError(409, 'HR_PAYROLL_CHECKLIST_INCOMPLETE', 'Selesaikan seluruh pemeriksaan payroll sebelum mengunci periode');
        const run = await repository.lockCloseChecklistPayrollRuns({ month }, transaction);
        if (!run || run.status !== 'approved' || run.finance_status !== 'posted') throw new AppError(409, 'HR_PAYROLL_CLOSE_PREREQUISITE', 'Payroll harus disetujui dan jurnal payroll harus diposting sebelum penguncian');
        const tasks = json(checklist.tasks);
        if (tasks.find((task) => task.key === 'bank_reconciled')?.complete) {
          const reconciliation = await repository.lockCloseChecklistPayrollBankReconciliations({ runId: run.id }, transaction);
          if (!reconciliation) throw new AppError(409, 'HR_PAYROLL_BANK_RECONCILIATION_REQUIRED', 'Checklist menyatakan rekonsiliasi bank selesai, tetapi belum ada rekonsiliasi yang cocok');
        }
        if (tasks.find((task) => task.key === 'payments_updated')?.complete) {
          const outstandingPayments = await repository.lockCloseChecklistPayrollLines({ runId: run.id }, transaction);
          if (Number(outstandingPayments.count) > 0) throw new AppError(409, 'HR_PAYROLL_PAYMENTS_PENDING', 'Semua pembayaran harus ditandai dibayar sebelum checklist ditutup');
        }
        await repository.lockCloseChecklistUpdatePayrollCloseChecklists({ actorId, id: checklist.id }, transaction);
        await audit(run.id, actorId, 'period_locked', null, { month }, transaction);
        return { ...checklist, status: 'locked', locked_by: actorId };
      });
    }
  };
}

export const hrisFinanceService = createHrisFinanceService();
