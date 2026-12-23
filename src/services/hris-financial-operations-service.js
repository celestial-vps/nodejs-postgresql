import { randomUUID } from 'node:crypto';
import { HrisFinancialOperationsRepository } from '../repositories/hris-financial-operations-repository.js';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

export function createHrisFinancialOperationsService({ db, idGenerator = randomUUID } = {}) {
  const transactionManager = new TransactionManager(db);
  const repository = new HrisFinancialOperationsRepository(db);
  return {
    async requestCompensationChange(input, actorId) {
      return transactionManager.run(async (transaction) => {
        const employee = await repository.requestCompensationChangeEmployees({ id: input.employeeId }, transaction);
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        const pending = await repository.requestCompensationChangeCompensationChangeRequests({ id: input.employeeId }, transaction);
        if (pending) throw new AppError(409, 'HR_COMPENSATION_CHANGE_PENDING', 'Karyawan sudah memiliki perubahan kompensasi yang menunggu persetujuan');
        return repository.requestCompensationChangeInsertCompensationChangeRequests({ id: idGenerator(), employeeId: employee.id, oldSalary: employee.monthly_base_salary, newSalary: input.newSalary,
            oldAllowance: employee.monthly_fixed_allowance, newAllowance: input.newAllowance ?? employee.monthly_fixed_allowance,
            effectiveDate: input.effectiveDate, reason: input.reason, actorId }, transaction);
      });
    },
    async listCompensationChanges(status = 'all') {
      return repository.listCompensationChanges(status);
    },
    async decideCompensationChange(id, actorId, decision, decisionNote) {
      return transactionManager.run(async (transaction) => {
        const change = await repository.decideCompensationChangeCompensationChangeRequests({ id }, transaction);
        if (!change) throw new AppError(404, 'HR_COMPENSATION_CHANGE_NOT_FOUND', 'Permintaan perubahan kompensasi tidak ditemukan');
        if (change.status !== 'pending') throw new AppError(409, 'HR_COMPENSATION_CHANGE_PROCESSED', 'Permintaan kompensasi sudah diproses');
        if (change.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui perubahan kompensasinya sendiri');
        if (decision === 'rejected') {
          await repository.decideCompensationChangeUpdateCompensationChangeRequests({ id, actorId, note: decisionNote ?? null }, transaction);
          return { ...change, status: 'rejected', decided_by: actorId, decision_note: decisionNote ?? null };
        }
        const posted = await repository.decideCompensationChangePayrollFinanceEntries({ date: change.effective_date }, transaction);
        if (posted) throw new AppError(409, 'HR_COMPENSATION_PERIOD_POSTED', 'Periode payroll sudah dijurnal; gunakan periode efektif berikutnya');
        await repository.decideCompensationChangeUpdateCompensationChangeRequests2({ id, actorId, note: decisionNote ?? null }, transaction);
        await repository.decideCompensationChangeInsertCompensationHistory({ historyId: idGenerator(), employeeId: change.employee_id, oldSalary: change.old_salary, newSalary: change.new_salary,
            oldAllowance: change.old_allowance, newAllowance: change.new_allowance, date: change.effective_date, reason: change.reason, actorId, id }, transaction);
        return { ...change, status: 'approved', decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async compensationHistory(employeeId) {
      return repository.compensationHistory({ employeeId });
    },
    async simulateRaise({ percent, department, branchCode, headcount = 0 }) {
      const rows = await repository.simulateRaise({ department: department || null, branchCode: branchCode || null });
      const existingCount = Number(rows?.headcount ?? 0);
      const count = existingCount + Number(headcount);
      const current = Number(rows?.monthly_cost ?? 0);
      const raiseImpact = current * Number(percent) / 100;
      const hireImpact = existingCount ? (current / existingCount) * Number(headcount) : 0;
      const added = raiseImpact + hireImpact;
      return { headcount: count, currentMonthlyCost: current.toFixed(2), raisePercent: Number(percent), increasedMonthlyCost: added.toFixed(2), projectedMonthlyCost: (current + added).toFixed(2), annualizedImpact: (added * 12).toFixed(2) };
    },
    async payrollAnomalies(runId) {
      return repository.payrollAnomalies({ runId });
    },
    async duplicatePayoutAccounts() {
      return repository.duplicatePayoutAccounts();
    },
    async listLiabilities(runId) {
      return repository.listLiabilities({ runId: runId ?? null });
    },
    async forecastLiabilities() {
      return repository.forecastLiabilities();
    },
    async setLiabilitySettlement(id, settledAmount, dueDate, reference) {
      const row = await repository.setLiabilitySettlement({ id, settledAmount, dueDate: dueDate ?? null, reference: reference ?? null });
      if (!row) throw new AppError(404, 'HR_PAYROLL_LIABILITY_NOT_FOUND', 'Kewajiban payroll tidak ditemukan');
      return row;
    },
    async createPayrollCorrection(runId, input, actorId) {
      const totalDebit = input.lines.reduce((sum, line) => sum + Math.round(Number(line.debit || 0) * 100), 0);
      const totalCredit = input.lines.reduce((sum, line) => sum + Math.round(Number(line.credit || 0) * 100), 0);
      if (!input.lines.length || totalDebit !== totalCredit) throw new AppError(400, 'HR_CORRECTION_UNBALANCED', 'Baris koreksi harus seimbang dan memiliki nilai');
      const entry = await repository.createPayrollCorrectionPayrollFinanceEntries({ runId });
      if (!entry || !['posted','reversed'].includes(entry.status)) throw new AppError(409, 'HR_CORRECTION_PAYROLL_NOT_POSTED', 'Koreksi memerlukan payroll yang sudah pernah dijurnal');
      return repository.createPayrollCorrectionInsertPayrollCorrections({ id: idGenerator(), runId, description: input.description, lines: JSON.stringify(input.lines), reason: input.reason, actorId });
    },
    async listPayrollCorrections(runId) {
      return repository.listPayrollCorrections({ runId: runId ?? null });
    },
    async decidePayrollCorrection(id, actorId, decision, decisionNote) {
      return transactionManager.run(async (transaction) => {
        const correction = await repository.decidePayrollCorrectionPayrollCorrections({ id }, transaction);
        if (!correction) throw new AppError(404, 'HR_CORRECTION_NOT_FOUND', 'Koreksi payroll tidak ditemukan');
        if (correction.status !== 'pending') throw new AppError(409, 'HR_CORRECTION_PROCESSED', 'Koreksi payroll sudah diproses');
        if (correction.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui koreksi payroll sendiri');
        await repository.decidePayrollCorrectionUpdatePayrollCorrections({ id, actorId, note: decisionNote ?? null, status: decision }, transaction);
        return { ...correction, status: decision, decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async postPayrollCorrection(id, actorId) {
      return transactionManager.run(async (transaction) => {
        const correction = await repository.postPayrollCorrectionPayrollCorrections({ id }, transaction);
        if (!correction || correction.status !== 'approved') throw new AppError(409, 'HR_CORRECTION_NOT_APPROVED', 'Koreksi payroll harus disetujui sebelum diposting');
        const run = await repository.postPayrollCorrectionPayrollRuns({ id: correction.payroll_run_id }, transaction);
        const closed = await repository.postPayrollCorrectionAccountingPeriods({ date: run.payroll_month }, transaction);
        if (closed) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode jurnal koreksi sudah ditutup');
        const lines = typeof correction.lines === 'string' ? JSON.parse(correction.lines) : correction.lines;
        const accounts = await repository.postPayrollCorrectionAccountingAccounts({ codes: [...new Set(lines.map((line) => line.accountCode))] }, transaction);
        const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
        if (accountIds.size !== new Set(lines.map((line) => line.accountCode)).size) throw new AppError(400, 'HR_CORRECTION_ACCOUNT_INVALID', 'COA pada jurnal koreksi tidak aktif atau tidak ditemukan');
        const journalId = idGenerator();
        await repository.postPayrollCorrectionInsertAccountingJournals({ id: journalId, date: run.payroll_month, description: correction.description, sourceId: correction.id, actorId }, transaction);
        for (const line of lines) await repository.postPayrollCorrectionInsertAccountingJournalLines({ id: idGenerator(), journalId, accountId: accountIds.get(line.accountCode), description: line.description ?? correction.description, debit: line.debit ?? 0, credit: line.credit ?? 0 }, transaction);
        await repository.postPayrollCorrectionUpdatePayrollCorrections({ id, journalId }, transaction);
        return { id, journalId, status: 'posted' };
      });
    },
    async requestPeriodReopen(month, reason, actorId) {
      return repository.requestPeriodReopen({ id: idGenerator(), month, reason, actorId });
    },
    async listPeriodReopenRequests() {
      return repository.listPeriodReopenRequests();
    },
    async decidePeriodReopen(id, actorId, decision, decisionNote) {
      return transactionManager.run(async (transaction) => {
        const request = await repository.decidePeriodReopenPayrollPeriodReopenRequests({ id }, transaction);
        if (!request) throw new AppError(404, 'HR_PERIOD_REOPEN_NOT_FOUND', 'Permintaan pembukaan kembali periode tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_PERIOD_REOPEN_PROCESSED', 'Permintaan sudah diproses');
        if (request.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui permintaannya sendiri');
        await repository.decidePeriodReopenUpdatePayrollPeriodReopenRequests({ id, decision, actorId, note: decisionNote ?? null }, transaction);
        if (decision === 'approved') await repository.decidePeriodReopenUpdatePayrollCloseChecklists({ month: request.payroll_month }, transaction);
        return { ...request, status: decision, decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async laborCostAnalytics(from, to) {
      return repository.laborCostAnalytics({ from, to });
    },
    async shiftCoverage(from, to) {
      return repository.shiftCoverage({ from, to });
    },
    async shiftBudgetWarnings(from, to) {
      return repository.shiftBudgetWarnings({ from, to });
    },
    async turnoverAnalytics(from, to) {
      return repository.turnoverAnalytics({ from, to });
    },
    async recruitmentAnalytics(from, to) {
      return repository.recruitmentAnalytics({ from, to });
    },
    async trainingCostAnalytics(from, to) {
      return repository.trainingCostAnalytics({ from, to });
    },
    async trainingKpiImpact(from, to) {
      return repository.trainingKpiImpact({ from, to });
    },
    async overtimePatterns(from, to) {
      return repository.overtimePatterns({ from, to });
    },
    async forecastPayrollCost() {
      return repository.forecastPayrollCost();
    },
    async expiringHrDocuments(withinDays = 60) {
      return repository.expiringHrDocuments({ days: withinDays });
    },
    async expenseAnalytics(from, to) {
      return repository.expenseAnalytics({ from, to });
    },
    async setRecruitmentBudget(openingId, approvedBudget, actualCost) {
      const row = await repository.setRecruitmentBudget({ openingId, approvedBudget, actualCost });
      if (!row) throw new AppError(404, 'HR_OPENING_NOT_FOUND', 'Lowongan tidak ditemukan');
      return row;
    },
    async setTrainingCost(programId, budgetAmount, actualCost) {
      const row = await repository.setTrainingCost({ programId, budgetAmount, actualCost });
      if (!row) throw new AppError(404, 'HR_TRAINING_PROGRAM_NOT_FOUND', 'Program pelatihan tidak ditemukan');
      return row;
    },
    async listExpensePolicies() {
      return repository.listExpensePolicies();
    },
    async saveExpensePolicy(input, actorId) {
      return repository.saveExpensePolicy({ id: idGenerator(), ...input, department: input.department || null, jobTitle: input.jobTitle || null,
          monthlyLimit: input.monthlyLimit ?? null, effectiveTo: input.effectiveTo ?? null, expenseAccountCode: input.expenseAccountCode ?? null, actorId });
    },
    async listExpenseApprovalTiers() {
      return repository.listExpenseApprovalTiers();
    },
    async saveExpenseApprovalTier(input) {
      return repository.saveExpenseApprovalTier({ id: idGenerator(), ...input, maxAmount: input.maxAmount ?? null });
    },
    async createTravelAdvance(input, actorId) {
      const employee = await repository.createTravelAdvanceEmployees({ employeeId: input.employeeId });
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      const policy = await repository.createTravelAdvanceTravelPolicies({ startDate: input.startDate, jobTitle: employee.job_title, destination: input.destination });
      if (policy) {
        const days = Math.floor((Date.parse(`${input.endDate}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86400000) + 1;
        if (Number(input.amount) > Number(policy.daily_limit) * days) throw new AppError(400, 'HR_TRAVEL_POLICY_LIMIT', 'Uang muka melebihi batas kebijakan perjalanan dinas');
      }
      return repository.createTravelAdvanceInsertTravelAdvances({ id: idGenerator(), ...input, actorId });
    },
    async listTravelAdvances(status = 'all') {
      return repository.listTravelAdvances(status);
    },
    async decideTravelAdvance(id, actorId, decision) {
      const transition = { approved: ['pending','approved'], rejected: ['pending','rejected'], paid: ['approved','paid'] }[decision];
      const row = await repository.decideTravelAdvance({ id, actorId, from: transition[0], to: transition[1] });
      if (!row) throw new AppError(409, 'HR_TRAVEL_ADVANCE_INVALID_STATE', 'Uang muka perjalanan tidak dapat diproses pada status saat ini');
      return row;
    },
    async settleTravelAdvance(id, accountedAmount, returnedAmount, notes) {
      const row = await repository.settleTravelAdvance({ id, accountedAmount, returnedAmount, notes: notes ?? null });
      if (!row) throw new AppError(409, 'HR_TRAVEL_ADVANCE_BALANCE_INVALID', 'Pertanggungjawaban harus sesuai nilai uang muka');
      return row;
    },
    async createEmployeeLoan(input, actorId) {
      return repository.createEmployeeLoan({ id: idGenerator(), ...input, actorId });
    },
    async listEmployeeLoans(status = 'all') {
      return repository.listEmployeeLoans(status);
    },
    async decideEmployeeLoan(id, actorId, decision) {
      const status = decision === 'approved' ? 'active' : 'cancelled';
      const row = await repository.decideEmployeeLoan({ id, status, actorId });
      if (!row) throw new AppError(409, 'HR_EMPLOYEE_LOAN_INVALID_STATE', 'Pinjaman karyawan sudah diproses');
      return row;
    },
    async listBenefitPlans() { return repository.listBenefitPlans(); },
    async createBenefitPlan(input, actorId) {
      return repository.createBenefitPlan({ id: idGenerator(), ...input, eligibility: JSON.stringify(input.eligibility ?? {}), actorId });
    },
    async listEmployeeBenefits() {
      return repository.listEmployeeBenefits();
    },
    async enrollEmployeeBenefit(input, actorId) {
      return repository.enrollEmployeeBenefit({ id: idGenerator(), ...input, metadata: JSON.stringify(input.metadata ?? {}), actorId });
    },
    async createBenefitInvoice(input, actorId) {
      const expected = await repository.createBenefitInvoiceEmployeeBenefits({ planId: input.benefitPlanId, periodStart: input.periodStart, periodEnd: input.periodEnd });
      const expectedAmount = Number(expected.total);
      return repository.createBenefitInvoiceInsertBenefitInvoices({ id: idGenerator(), planId: input.benefitPlanId, periodStart: input.periodStart, periodEnd: input.periodEnd,
          reference: input.vendorReference, expectedAmount, billedAmount: input.billedAmount,
          status: Math.abs(expectedAmount-Number(input.billedAmount)) < 0.01 ? 'matched' : 'exception', actorId });
    },
    async listBenefitInvoices() {
      return repository.listBenefitInvoices();
    },
    async markBenefitInvoicePaid(id, reference) {
      const row = await repository.markBenefitInvoicePaid({ id, reference: reference ?? null });
      if (!row) throw new AppError(409, 'HR_BENEFIT_INVOICE_UNMATCHED', 'Invoice harus direkonsiliasi sebelum ditandai lunas');
      return row;
    },
    async listTaxDocuments(employeeId = null) {
      return repository.listTaxDocuments({ employeeId });
    },
    async createTaxDocument(input, actorId) {
      return repository.createTaxDocument({ id: idGenerator(), ...input, documentNumber: input.documentNumber ?? null, documentDate: input.documentDate ?? null,
          expiresAt: input.expiresAt ?? null, storageKey: input.storageKey ?? null, actorId });
    },
    async listTravelPolicies() { return repository.listTravelPolicies(); },
    async saveTravelPolicy(input, actorId) {
      return repository.saveTravelPolicy({ id: idGenerator(), ...input, roleCode: input.roleCode || null, destinationRegion: input.destinationRegion || null,
          effectiveTo: input.effectiveTo ?? null, actorId });
    }
  };
}

export const hrisFinancialOperationsService = createHrisFinancialOperationsService();
