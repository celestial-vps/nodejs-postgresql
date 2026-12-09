import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const cents = (value) => Math.round(Number(value || 0) * 100);
const money = (value) => (value / 100).toFixed(2);
const json = (value) => typeof value === 'string' ? JSON.parse(value) : value;

export function createHrisFinanceService({ db = sequelize, idGenerator = randomUUID } = {}) {
  function assertEnabled() {
    if (!config.hrPayrollFinanceEnabled) throw new AppError(503, 'HR_PAYROLL_FINANCE_DISABLED', 'Integrasi payroll-keuangan dinonaktifkan melalui konfigurasi');
  }
  async function payroll(runId, transaction) {
    const rows = await db.query(`SELECT r.*, l.*, e.employee_code, e.full_name, e.department,
      e.branch_code, e.cost_center_code FROM hr_payroll_runs r JOIN hr_payroll_lines l ON l.payroll_run_id=r.id
      JOIN hr_employees e ON e.id=l.employee_id WHERE r.id=:runId ORDER BY e.employee_code`, {
      replacements: { runId }, type: QueryTypes.SELECT, transaction
    });
    if (!rows.length) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
    return rows;
  }

  async function buildPreview(runId, transaction) {
    assertEnabled();
    const rows = await payroll(runId, transaction);
    const setting = (await db.query("SELECT component_accounts, allocation_rules FROM hr_finance_settings WHERE id='default'", {
      type: QueryTypes.SELECT, plain: true, transaction
    })) ?? { component_accounts: {}, allocation_rules: {} };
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
    await db.query(`INSERT INTO hr_payroll_finance_audit(id,payroll_run_id,actor_id,action,reason,snapshot)
      VALUES(:id,:runId,:actorId,:action,:reason,:snapshot::jsonb)`, {
      replacements: { id: idGenerator(), runId, actorId, action, reason: reason ?? null, snapshot: JSON.stringify(snapshot ?? {}) }, transaction
    });
  }

  return {
    async getSettings() {
      assertEnabled();
      const row = await db.query("SELECT component_accounts, allocation_rules, updated_by, updated_at FROM hr_finance_settings WHERE id='default'", { type: QueryTypes.SELECT, plain: true });
      return row ?? { component_accounts: {}, allocation_rules: {} };
    },
    async saveSettings(input, actorId) {
      assertEnabled();
      await db.query(`INSERT INTO hr_finance_settings(id,component_accounts,allocation_rules,updated_by) VALUES('default',CAST(:accounts AS jsonb),CAST(:rules AS jsonb),:actorId)
        ON CONFLICT(id) DO UPDATE SET component_accounts=EXCLUDED.component_accounts, allocation_rules=EXCLUDED.allocation_rules, updated_by=EXCLUDED.updated_by, updated_at=now()`, {
        replacements: { accounts: JSON.stringify(input.componentAccounts), rules: JSON.stringify(input.allocationRules), actorId }
      });
      return this.getSettings();
    },
    async preview(runId) { return buildPreview(runId); },
    async list(runId) {
      assertEnabled();
      const where = runId ? 'WHERE f.payroll_run_id=:runId' : '';
      return db.query(`SELECT f.*, r.payroll_month, r.status AS payroll_status FROM hr_payroll_finance_entries f JOIN hr_payroll_runs r ON r.id=f.payroll_run_id ${where} ORDER BY r.payroll_month DESC`, {
        replacements: { runId }, type: QueryTypes.SELECT
      });
    },
    async post(runId, actorId) {
      assertEnabled();
      return db.transaction(async (transaction) => {
        const rows = await payroll(runId, transaction);
        if (rows[0].status !== 'approved') throw new AppError(409, 'HR_PAYROLL_NOT_APPROVED', 'Payroll harus disetujui sebelum diposting');
        const period = rows[0].payroll_month;
        const preview = await buildPreview(runId, transaction);
        const prior = await db.query('SELECT * FROM hr_payroll_finance_entries WHERE payroll_run_id=:runId FOR UPDATE', { replacements: { runId }, type: QueryTypes.SELECT, plain: true, transaction });
        if (prior?.status === 'posted') throw new AppError(409, 'HR_PAYROLL_ALREADY_POSTED', 'Jurnal payroll sudah diposting');
        if (prior?.status === 'reversed') throw new AppError(409, 'HR_PAYROLL_JOURNAL_REVERSED', 'Jurnal payroll yang sudah dibalik tidak dapat diposting ulang; buat payroll koreksi untuk periode terbuka');
        const accounts = await db.query('SELECT id,code FROM accounting_accounts WHERE active=true AND code=ANY(:codes)', {
          replacements: { codes: [...new Set(preview.lines.map((line) => line.accountCode))] }, type: QueryTypes.SELECT, transaction
        });
        const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
        if (accountIds.size !== new Set(preview.lines.map((line) => line.accountCode)).size) throw new AppError(409, 'HR_PAYROLL_ACCOUNT_MAPPING_INVALID', 'Pemetaan COA payroll memiliki akun yang tidak aktif atau tidak ditemukan');
        const closed = await db.query('SELECT id FROM accounting_periods WHERE status=\'closed\' AND start_date<=:date AND end_date>=:date LIMIT 1', { replacements: { date: period }, type: QueryTypes.SELECT, plain: true, transaction });
        if (closed) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode akuntansi payroll telah ditutup');
        const journalId = idGenerator();
        await db.query(`INSERT INTO accounting_journals(id,entry_date,description,source_type,source_id,created_by)
          VALUES(:id,:date,:description,'hr_payroll',:sourceId,:actorId)`, {
          replacements: { id: journalId, date: period, description: `Payroll ${period.slice(0,7)}`, sourceId: runId, actorId }, transaction
        });
        const journalLines = preview.lines.map((line) => ({ id: idGenerator(), journalId, accountId: accountIds.get(line.accountCode), description: `${line.component} · ${line.branchCode} · ${line.costCenterCode}`, debit: line.direction === 'debit' ? line.amount : '0.00', credit: line.direction === 'credit' ? line.amount : '0.00' }));
        for (const line of journalLines) await db.query(`INSERT INTO accounting_journal_lines(id,journal_id,account_id,description,debit,credit) VALUES(:id,:journalId,:accountId,:description,:debit,:credit)`, { replacements: line, transaction });
        const entryId = prior?.id ?? idGenerator();
        await db.query(`INSERT INTO hr_payroll_finance_entries(id,payroll_run_id,journal_id,status,preview,approved_by,approved_at) VALUES(:id,:runId,:journalId,'posted',:preview::jsonb,:actorId,now())
          ON CONFLICT(payroll_run_id) DO UPDATE SET journal_id=EXCLUDED.journal_id,status='posted',preview=EXCLUDED.preview,approved_by=EXCLUDED.approved_by,approved_at=now(),reversal_journal_id=NULL,reversal_reason=NULL`, {
          replacements: { id: entryId, runId, journalId, preview: JSON.stringify(preview), actorId }, transaction
        });
        const liabilities = await db.query(`SELECT SUM(pph21) AS pph21,SUM(bpjs_health_employee+bpjs_jht_employee+bpjs_jp_employee) AS bpjs_employee,
          SUM(bpjs_employer_total) AS bpjs_employer,SUM(other_deduction) AS other_deduction FROM hr_payroll_lines WHERE payroll_run_id=:runId`, {
          replacements: { runId }, type: QueryTypes.SELECT, plain: true, transaction
        });
        const liabilityRows = [
          ['net_pay', rows[0].net_total], ['pph21', liabilities.pph21], ['bpjs_employee', liabilities.bpjs_employee],
          ['bpjs_employer', liabilities.bpjs_employer], ['other_deduction', liabilities.other_deduction]
        ];
        for (const [liabilityType, amount] of liabilityRows) await db.query(`INSERT INTO hr_payroll_liability_settlements(id,payroll_run_id,liability_type,amount)
          VALUES(:id,:runId,:liabilityType,:amount) ON CONFLICT(payroll_run_id,liability_type) DO NOTHING`, {
          replacements: { id: idGenerator(), runId, liabilityType, amount: amount ?? 0 }, transaction
        });
        await audit(runId, actorId, 'posted', null, { journalId, preview }, transaction);
        return { journalId, ...preview, status: 'posted' };
      });
    },
    async reverse(runId, reason, actorId) {
      assertEnabled();
      return db.transaction(async (transaction) => {
        const entry = await db.query('SELECT * FROM hr_payroll_finance_entries WHERE payroll_run_id=:runId FOR UPDATE', { replacements: { runId }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!entry || entry.status !== 'posted') throw new AppError(409, 'HR_PAYROLL_NOT_POSTED', 'Hanya jurnal payroll terposting yang dapat dibalik');
        const lines = await db.query('SELECT * FROM accounting_journal_lines WHERE journal_id=:journalId', { replacements: { journalId: entry.journal_id }, type: QueryTypes.SELECT, transaction });
        const reversalId = idGenerator();
        const period = (await payroll(runId, transaction))[0].payroll_month;
        const reversalDate = new Date().toISOString().slice(0, 10);
        const closedPeriod = await db.query("SELECT id FROM accounting_periods WHERE status='closed' AND start_date<=:date AND end_date>=:date LIMIT 1", {
          replacements: { date: reversalDate }, type: QueryTypes.SELECT, plain: true, transaction
        });
        if (closedPeriod) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode akuntansi saat ini ditutup; jurnal pembalik tidak dapat dibuat');
        await db.query(`INSERT INTO accounting_journals(id,entry_date,description,source_type,source_id,created_by) VALUES(:id,:date,:description,'hr_payroll_reversal',:sourceId,:actorId)`, {
          replacements: { id: reversalId, date: reversalDate, description: `Pembalik payroll ${period.slice(0,7)}: ${reason}`, sourceId: runId, actorId }, transaction
        });
        for (const line of lines) await db.query(`INSERT INTO accounting_journal_lines(id,journal_id,account_id,description,debit,credit) VALUES(:id,:journalId,:accountId,:description,:debit,:credit)`, {
          replacements: { id: idGenerator(), journalId: reversalId, accountId: line.account_id, description: line.description, debit: line.credit, credit: line.debit }, transaction
        });
        await db.query(`UPDATE hr_payroll_finance_entries SET status='reversed',reversal_journal_id=:reversalId,reversal_reason=:reason,reversed_by=:actorId,reversed_at=now(),updated_at=now() WHERE id=:id`, {
          replacements: { reversalId, reason, actorId, id: entry.id }, transaction
        });
        await audit(runId, actorId, 'reversed', reason, { originalJournalId: entry.journal_id, reversalJournalId: reversalId }, transaction);
        return { status: 'reversed', reversalJournalId: reversalId };
      });
    },
    async reconcile(runId, statementTotal, reference, actorId) {
      assertEnabled();
      const run = await db.query('SELECT net_total,status FROM hr_payroll_runs WHERE id=:runId', { replacements: { runId }, type: QueryTypes.SELECT, plain: true });
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
      const status = cents(statementTotal) === cents(run.net_total) ? 'matched' : 'exception';
        const row = await db.query(`INSERT INTO hr_payroll_bank_reconciliations(id,payroll_run_id,reference,statement_total,matched_total,status,created_by)
        VALUES(:id,:runId,:reference,:statementTotal,:matchedTotal,:status,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), runId, reference: reference ?? null, statementTotal, matchedTotal: run.net_total, status, actorId }, type: QueryTypes.SELECT, plain: true
      });
      return row;
    },
    async reconcileBankLines(runId, statementLines, actorId) {
      assertEnabled();
      return db.transaction(async (transaction) => {
        const expected = await db.query(`SELECT employee_id,net_pay FROM hr_payroll_lines WHERE payroll_run_id=:runId`, {
          replacements: { runId }, type: QueryTypes.SELECT, transaction
        });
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
        await db.query(`INSERT INTO hr_payroll_bank_reconciliations(id,payroll_run_id,statement_total,matched_total,status,created_by)
          VALUES(:id,:runId,:statementTotal,:matchedTotal,:status,:actorId)`, {
          replacements: { id: reconciliationId, runId, statementTotal: money(statementTotal), matchedTotal: money(matchedTotal), status, actorId }, transaction
        });
        for (const item of details) await db.query(`INSERT INTO hr_payroll_bank_reconciliation_lines(id,reconciliation_id,employee_id,expected_amount,statement_amount,reference,status)
          VALUES(:id,:reconciliationId,:employeeId,:expectedAmount,:statementAmount,:reference,:status)`, {
          replacements: { id: idGenerator(), reconciliationId, employeeId: item.employeeId, expectedAmount: item.expectedAmount,
            statementAmount: item.statementAmount, reference: item.reference ?? null, status: item.status }, transaction
        });
        return { id: reconciliationId, runId, statementTotal: money(statementTotal), matchedTotal: money(matchedTotal), status, lines: details };
      });
    },
    async listBankReconciliationLines(reconciliationId) {
      return db.query(`SELECT l.*,e.employee_code,e.full_name FROM hr_payroll_bank_reconciliation_lines l JOIN hr_employees e ON e.id=l.employee_id
        WHERE l.reconciliation_id=:reconciliationId ORDER BY e.employee_code`, { replacements: { reconciliationId }, type: QueryTypes.SELECT });
    },
    async setPayment(runId, employeeId, status, reference, note, actorId) {
      assertEnabled();
      return db.transaction(async (transaction) => {
      const previous = await db.query('SELECT status FROM hr_payroll_payment_status WHERE payroll_run_id=:runId AND employee_id=:employeeId FOR UPDATE', {
        replacements: { runId, employeeId }, type: QueryTypes.SELECT, plain: true, transaction
      });
      const updated = await db.query(`INSERT INTO hr_payroll_payment_status(payroll_run_id,employee_id,status,reference,note,updated_by,paid_at) VALUES(:runId,:employeeId,:status,:reference,:note,:actorId,CASE WHEN :status='paid' THEN now() ELSE NULL END)
        ON CONFLICT(payroll_run_id,employee_id) DO UPDATE SET status=EXCLUDED.status,reference=EXCLUDED.reference,note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,paid_at=EXCLUDED.paid_at,updated_at=now() RETURNING *`, {
        replacements: { runId, employeeId, status, reference: reference ?? null, note: note ?? null, actorId }, type: QueryTypes.SELECT, plain: true, transaction
      });
      await db.query(`INSERT INTO hr_payroll_payment_events(id,payroll_run_id,employee_id,previous_status,status,reference,note,changed_by)
        VALUES(:id,:runId,:employeeId,:previousStatus,:status,:reference,:note,:actorId)`, {
        replacements: { id: idGenerator(), runId, employeeId, previousStatus: previous?.status ?? null, status, reference: reference ?? null, note: note ?? null, actorId }, transaction
      });
      return updated;
      });
    },
    async getAudit(runId) { assertEnabled(); return db.query('SELECT * FROM hr_payroll_finance_audit WHERE payroll_run_id=:runId ORDER BY created_at DESC', { replacements: { runId }, type: QueryTypes.SELECT }); },
    async journalReconciliation(runId) {
      assertEnabled();
      const entry = await db.query(`SELECT f.journal_id,f.preview,r.payroll_month FROM hr_payroll_finance_entries f JOIN hr_payroll_runs r ON r.id=f.payroll_run_id
        WHERE f.payroll_run_id=:runId AND f.status='posted'`, { replacements: { runId }, type: QueryTypes.SELECT, plain: true });
      if (!entry) throw new AppError(404, 'HR_PAYROLL_JOURNAL_NOT_POSTED', 'Jurnal payroll belum diposting');
      const actual = await db.query(`SELECT a.code AS account_code,SUM(l.debit) AS debit,SUM(l.credit) AS credit FROM accounting_journal_lines l
        JOIN accounting_accounts a ON a.id=l.account_id WHERE l.journal_id=:journalId GROUP BY a.code ORDER BY a.code`, { replacements: { journalId: entry.journal_id }, type: QueryTypes.SELECT });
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
        db.query('SELECT * FROM hr_payroll_runs WHERE id=:runId', { replacements: { runId }, type: QueryTypes.SELECT, plain: true }),
        db.query(`SELECT s.*,r.payroll_month,(s.amount-s.settled_amount) AS outstanding_amount FROM hr_payroll_liability_settlements s
          JOIN hr_payroll_runs r ON r.id=s.payroll_run_id WHERE s.payroll_run_id=:runId ORDER BY s.liability_type`, { replacements: { runId }, type: QueryTypes.SELECT }),
        this.listReconciliations(runId),
        this.getAudit(runId),
        this.list(runId),
        this.getPayments(runId)
      ]);
      if (!run) throw new AppError(404, 'HR_PAYROLL_RUN_NOT_FOUND', 'Payroll tidak ditemukan');
      const checklist = await db.query('SELECT * FROM hr_payroll_close_checklists WHERE payroll_month=:month', { replacements: { month: run.payroll_month }, type: QueryTypes.SELECT, plain: true });
      return { run, finance: finance[0] ?? null, journalReconciliation: await this.journalReconciliation(runId), liabilities, bankReconciliations: bank, audit: auditRows, payments, checklist };
    },
    async getPayments(runId) {
      assertEnabled();
      return db.query(`SELECT l.employee_id,e.employee_code,e.full_name,l.net_pay,COALESCE(p.status,'pending') AS status,p.reference,p.paid_at,p.note
        FROM hr_payroll_lines l JOIN hr_employees e ON e.id=l.employee_id LEFT JOIN hr_payroll_payment_status p
        ON p.payroll_run_id=l.payroll_run_id AND p.employee_id=l.employee_id WHERE l.payroll_run_id=:runId ORDER BY e.employee_code`, {
        replacements: { runId }, type: QueryTypes.SELECT
      });
    },
    async listReconciliations(runId) {
      assertEnabled();
      return db.query('SELECT * FROM hr_payroll_bank_reconciliations WHERE payroll_run_id=:runId ORDER BY created_at DESC', { replacements: { runId }, type: QueryTypes.SELECT });
    },
    async comparePeriods(from, to) {
      assertEnabled();
      return db.query(`SELECT r.payroll_month,r.employee_count,r.gross_total,r.deduction_total,r.net_total,
        COALESCE(SUM(l.bpjs_employer_total),0) AS employer_contribution_total
        FROM hr_payroll_runs r LEFT JOIN hr_payroll_lines l ON l.payroll_run_id=r.id
        WHERE r.status='approved' AND r.payroll_month BETWEEN :from AND :to GROUP BY r.id ORDER BY r.payroll_month`, {
        replacements: { from, to }, type: QueryTypes.SELECT
      });
    },
    async getBudgetActuals(from, to) {
      assertEnabled();
      const [actuals, budgets] = await Promise.all([db.query(`SELECT r.payroll_month,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,
        e.department,COALESCE(e.cost_center_code,e.department,'UNASSIGNED') AS cost_center_code,
        COUNT(DISTINCT e.id)::int AS headcount,SUM(l.gross_pay+l.bpjs_employer_total) AS labor_cost,
        SUM(l.overtime_pay) AS overtime_cost,SUM(l.bpjs_employer_total) AS employer_contribution
        FROM hr_payroll_runs r JOIN hr_payroll_lines l ON l.payroll_run_id=r.id JOIN hr_employees e ON e.id=l.employee_id
        WHERE r.status='approved' AND r.payroll_month BETWEEN :from AND :to
        GROUP BY r.payroll_month,e.branch_code,e.department,e.cost_center_code ORDER BY r.payroll_month,e.branch_code,e.department`, {
        replacements: { from, to }, type: QueryTypes.SELECT
      }), this.listBudgets(from, to)]);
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
      return db.query('SELECT * FROM hr_workforce_budgets WHERE period_start<=:to AND period_end>=:from ORDER BY period_start,branch_code,department', {
        replacements: { from, to }, type: QueryTypes.SELECT
      });
    },
    async saveBudget(input, actorId) {
      assertEnabled();
      const row = await db.query(`INSERT INTO hr_workforce_budgets(id,period_start,period_end,branch_code,department,cost_center_code,payroll_budget,headcount_budget,training_budget,recruitment_budget,created_by)
        VALUES(:id,:periodStart,:periodEnd,:branchCode,:department,:costCenterCode,:payrollBudget,:headcountBudget,:trainingBudget,:recruitmentBudget,:actorId)
        ON CONFLICT(period_start,branch_code,department,cost_center_code) DO UPDATE SET period_end=EXCLUDED.period_end,payroll_budget=EXCLUDED.payroll_budget,
        headcount_budget=EXCLUDED.headcount_budget,training_budget=EXCLUDED.training_budget,recruitment_budget=EXCLUDED.recruitment_budget,updated_at=now()
        WHERE hr_workforce_budgets.approved=false
        RETURNING *`, { replacements: { id: idGenerator(), ...input, branchCode: input.branchCode || 'UNASSIGNED', costCenterCode: input.costCenterCode || input.department, actorId }, type: QueryTypes.SELECT, plain: true });
      if (!row) throw new AppError(409, 'HR_WORKFORCE_BUDGET_APPROVED', 'Anggaran yang telah disetujui tidak dapat diubah');
      return row;
    },
    async approveBudget(id, actorId) {
      assertEnabled();
      const row = await db.query('UPDATE hr_workforce_budgets SET approved=true,approved_by=:actorId,approved_at=now(),updated_at=now() WHERE id=:id RETURNING *', {
        replacements: { id, actorId }, type: QueryTypes.SELECT, plain: true
      });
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
      await db.query('INSERT INTO hr_payroll_close_checklists(id,payroll_month,tasks,created_by) VALUES(:id,:month,CAST(:tasks AS jsonb),:actorId) ON CONFLICT(payroll_month) DO NOTHING', {
        replacements: { id: idGenerator(), month, tasks: JSON.stringify(tasks), actorId }
      });
      return db.query('SELECT * FROM hr_payroll_close_checklists WHERE payroll_month=:month', { replacements: { month }, type: QueryTypes.SELECT, plain: true });
    },
    async updateCloseChecklist(month, taskUpdates, actorId) {
      assertEnabled();
      const existing = await this.getCloseChecklist(month, actorId);
      if (existing.status === 'locked') throw new AppError(409, 'HR_PAYROLL_PERIOD_LOCKED', 'Checklist payroll sudah dikunci');
      const updateMap = new Map(taskUpdates.map((item) => [item.key, item.complete]));
      const tasks = json(existing.tasks).map((task) => updateMap.has(task.key) ? { ...task, complete: updateMap.get(task.key) } : task);
      const status = tasks.every((task) => task.complete) ? 'complete' : 'open';
      await db.query('UPDATE hr_payroll_close_checklists SET tasks=CAST(:tasks AS jsonb),status=:status,updated_at=now() WHERE payroll_month=:month', {
        replacements: { tasks: JSON.stringify(tasks), status, month }
      });
      return this.getCloseChecklist(month, actorId);
    },
    async lockCloseChecklist(month, actorId) {
      assertEnabled();
      return db.transaction(async (transaction) => {
        const checklist = await db.query('SELECT * FROM hr_payroll_close_checklists WHERE payroll_month=:month FOR UPDATE', { replacements: { month }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!checklist || checklist.status !== 'complete' || !json(checklist.tasks).every((task) => task.complete)) throw new AppError(409, 'HR_PAYROLL_CHECKLIST_INCOMPLETE', 'Selesaikan seluruh pemeriksaan payroll sebelum mengunci periode');
        const run = await db.query('SELECT r.id,r.status,f.status AS finance_status FROM hr_payroll_runs r LEFT JOIN hr_payroll_finance_entries f ON f.payroll_run_id=r.id WHERE r.payroll_month=:month', { replacements: { month }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!run || run.status !== 'approved' || run.finance_status !== 'posted') throw new AppError(409, 'HR_PAYROLL_CLOSE_PREREQUISITE', 'Payroll harus disetujui dan jurnal payroll harus diposting sebelum penguncian');
        const tasks = json(checklist.tasks);
        if (tasks.find((task) => task.key === 'bank_reconciled')?.complete) {
          const reconciliation = await db.query("SELECT id FROM hr_payroll_bank_reconciliations WHERE payroll_run_id=:runId AND status='matched' LIMIT 1", { replacements: { runId: run.id }, type: QueryTypes.SELECT, plain: true, transaction });
          if (!reconciliation) throw new AppError(409, 'HR_PAYROLL_BANK_RECONCILIATION_REQUIRED', 'Checklist menyatakan rekonsiliasi bank selesai, tetapi belum ada rekonsiliasi yang cocok');
        }
        if (tasks.find((task) => task.key === 'payments_updated')?.complete) {
          const outstandingPayments = await db.query(`SELECT COUNT(*)::int AS count FROM hr_payroll_lines l LEFT JOIN hr_payroll_payment_status p
            ON p.payroll_run_id=l.payroll_run_id AND p.employee_id=l.employee_id WHERE l.payroll_run_id=:runId AND COALESCE(p.status,'pending')<>'paid'`, {
            replacements: { runId: run.id }, type: QueryTypes.SELECT, plain: true, transaction
          });
          if (Number(outstandingPayments.count) > 0) throw new AppError(409, 'HR_PAYROLL_PAYMENTS_PENDING', 'Semua pembayaran harus ditandai dibayar sebelum checklist ditutup');
        }
        await db.query("UPDATE hr_payroll_close_checklists SET status='locked',locked_by=:actorId,locked_at=now(),updated_at=now() WHERE id=:id", { replacements: { actorId, id: checklist.id }, transaction });
        await audit(run.id, actorId, 'period_locked', null, { month }, transaction);
        return { ...checklist, status: 'locked', locked_by: actorId };
      });
    }
  };
}

export const hrisFinanceService = createHrisFinanceService();
