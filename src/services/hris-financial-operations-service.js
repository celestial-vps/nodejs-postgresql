import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createHrisFinancialOperationsService({ db = sequelize, idGenerator = randomUUID } = {}) {
  return {
    async requestCompensationChange(input, actorId) {
      return db.transaction(async (transaction) => {
        const employee = await db.query('SELECT * FROM hr_employees WHERE id=:id FOR UPDATE', { replacements: { id: input.employeeId }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        const pending = await db.query("SELECT id FROM hr_compensation_change_requests WHERE employee_id=:id AND status='pending' LIMIT 1", { replacements: { id: input.employeeId }, type: QueryTypes.SELECT, plain: true, transaction });
        if (pending) throw new AppError(409, 'HR_COMPENSATION_CHANGE_PENDING', 'Karyawan sudah memiliki perubahan kompensasi yang menunggu persetujuan');
        return db.query(`INSERT INTO hr_compensation_change_requests(id,employee_id,old_salary,new_salary,old_allowance,new_allowance,effective_date,reason,requested_by)
          VALUES(:id,:employeeId,:oldSalary,:newSalary,:oldAllowance,:newAllowance,:effectiveDate,:reason,:actorId) RETURNING *`, {
          replacements: { id: idGenerator(), employeeId: employee.id, oldSalary: employee.monthly_base_salary, newSalary: input.newSalary,
            oldAllowance: employee.monthly_fixed_allowance, newAllowance: input.newAllowance ?? employee.monthly_fixed_allowance,
            effectiveDate: input.effectiveDate, reason: input.reason, actorId }, type: QueryTypes.SELECT, plain: true, transaction
        });
      });
    },
    async listCompensationChanges(status = 'all') {
      return db.query(`SELECT c.*,e.employee_code,e.full_name,e.department FROM hr_compensation_change_requests c JOIN hr_employees e ON e.id=c.employee_id
        ${status === 'all' ? '' : 'WHERE c.status=:status'} ORDER BY c.created_at DESC`, { replacements: { status }, type: QueryTypes.SELECT });
    },
    async decideCompensationChange(id, actorId, decision, decisionNote) {
      return db.transaction(async (transaction) => {
        const change = await db.query('SELECT * FROM hr_compensation_change_requests WHERE id=:id FOR UPDATE', { replacements: { id }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!change) throw new AppError(404, 'HR_COMPENSATION_CHANGE_NOT_FOUND', 'Permintaan perubahan kompensasi tidak ditemukan');
        if (change.status !== 'pending') throw new AppError(409, 'HR_COMPENSATION_CHANGE_PROCESSED', 'Permintaan kompensasi sudah diproses');
        if (change.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui perubahan kompensasinya sendiri');
        if (decision === 'rejected') {
          await db.query("UPDATE hr_compensation_change_requests SET status='rejected',decided_by=:actorId,decision_note=:note,decided_at=now(),updated_at=now() WHERE id=:id", { replacements: { id, actorId, note: decisionNote ?? null }, transaction });
          return { ...change, status: 'rejected', decided_by: actorId, decision_note: decisionNote ?? null };
        }
        const posted = await db.query(`SELECT f.id FROM hr_payroll_finance_entries f JOIN hr_payroll_runs r ON r.id=f.payroll_run_id
          WHERE f.status='posted' AND r.payroll_month=date_trunc('month',CAST(:date AS date))::date LIMIT 1`, { replacements: { date: change.effective_date }, type: QueryTypes.SELECT, plain: true, transaction });
        if (posted) throw new AppError(409, 'HR_COMPENSATION_PERIOD_POSTED', 'Periode payroll sudah dijurnal; gunakan periode efektif berikutnya');
        await db.query("UPDATE hr_compensation_change_requests SET status='approved',decided_by=:actorId,decision_note=:note,decided_at=now(),updated_at=now() WHERE id=:id", { replacements: { id, actorId, note: decisionNote ?? null }, transaction });
        await db.query(`INSERT INTO hr_compensation_history(id,employee_id,old_salary,new_salary,old_allowance,new_allowance,effective_date,reason,approved_by,source_request_id)
          VALUES(:historyId,:employeeId,:oldSalary,:newSalary,:oldAllowance,:newAllowance,:date,:reason,:actorId,:id)`, {
          replacements: { historyId: idGenerator(), employeeId: change.employee_id, oldSalary: change.old_salary, newSalary: change.new_salary,
            oldAllowance: change.old_allowance, newAllowance: change.new_allowance, date: change.effective_date, reason: change.reason, actorId, id }, transaction
        });
        return { ...change, status: 'approved', decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async compensationHistory(employeeId) {
      return db.query('SELECT * FROM hr_compensation_history WHERE employee_id=:employeeId ORDER BY effective_date DESC,created_at DESC', { replacements: { employeeId }, type: QueryTypes.SELECT });
    },
    async simulateRaise({ percent, department, branchCode, headcount = 0 }) {
      const rows = await db.query(`SELECT COUNT(*)::int AS headcount,COALESCE(SUM(monthly_base_salary+monthly_fixed_allowance),0) AS monthly_cost
        FROM hr_employees WHERE status='active' AND (CAST(:department AS varchar) IS NULL OR department=:department) AND (CAST(:branchCode AS varchar) IS NULL OR branch_code=:branchCode)`, {
        replacements: { department: department || null, branchCode: branchCode || null }, type: QueryTypes.SELECT, plain: true
      });
      const existingCount = Number(rows?.headcount ?? 0);
      const count = existingCount + Number(headcount);
      const current = Number(rows?.monthly_cost ?? 0);
      const raiseImpact = current * Number(percent) / 100;
      const hireImpact = existingCount ? (current / existingCount) * Number(headcount) : 0;
      const added = raiseImpact + hireImpact;
      return { headcount: count, currentMonthlyCost: current.toFixed(2), raisePercent: Number(percent), increasedMonthlyCost: added.toFixed(2), projectedMonthlyCost: (current + added).toFixed(2), annualizedImpact: (added * 12).toFixed(2) };
    },
    async payrollAnomalies(runId) {
      return db.query(`WITH current_run AS (SELECT l.*,e.employee_code,e.full_name,e.department,e.branch_code FROM hr_payroll_lines l JOIN hr_employees e ON e.id=l.employee_id WHERE l.payroll_run_id=:runId),
        history AS (SELECT l.employee_id,AVG(l.gross_pay) AS avg_gross,AVG(l.overtime_pay) AS avg_overtime,AVG(l.other_deduction) AS avg_deduction
          FROM hr_payroll_lines l JOIN hr_payroll_runs r ON r.id=l.payroll_run_id JOIN current_run c ON c.employee_id=l.employee_id
          WHERE r.status='approved' AND r.payroll_month<(SELECT payroll_month FROM hr_payroll_runs WHERE id=:runId)
          GROUP BY l.employee_id),
        duplicate_net AS (SELECT net_pay,COUNT(*) AS count FROM current_run GROUP BY net_pay HAVING COUNT(*)>3)
        SELECT c.employee_id,c.employee_code,c.full_name,c.department,c.branch_code,c.gross_pay,c.overtime_pay,c.other_deduction,
          h.avg_gross,h.avg_overtime,h.avg_deduction,
          ARRAY_REMOVE(ARRAY[CASE WHEN h.avg_gross>0 AND c.gross_pay>h.avg_gross*2 THEN 'gross_pay_spike' END,
          CASE WHEN h.avg_overtime>0 AND c.overtime_pay>h.avg_overtime*2 THEN 'overtime_spike' END,
          CASE WHEN h.avg_deduction>0 AND c.other_deduction>h.avg_deduction*2 THEN 'deduction_spike' END,
          CASE WHEN c.net_pay<=0 THEN 'non_positive_net_pay' END,
          CASE WHEN d.count IS NOT NULL THEN 'repeated_net_amount_review' END],NULL) AS flags
        FROM current_run c LEFT JOIN history h ON h.employee_id=c.employee_id LEFT JOIN duplicate_net d ON d.net_pay=c.net_pay
        WHERE (h.avg_gross>0 AND c.gross_pay>h.avg_gross*2) OR (h.avg_overtime>0 AND c.overtime_pay>h.avg_overtime*2)
          OR (h.avg_deduction>0 AND c.other_deduction>h.avg_deduction*2) OR c.net_pay<=0 OR d.count IS NOT NULL ORDER BY c.employee_code`, {
        replacements: { runId }, type: QueryTypes.SELECT
      });
    },
    async duplicatePayoutAccounts() {
      return db.query(`SELECT a.account_fingerprint,COUNT(*)::int AS employee_count,ARRAY_AGG(e.employee_code ORDER BY e.employee_code) AS employee_codes
        FROM hr_employee_payout_accounts a JOIN hr_employees e ON e.id=a.employee_id WHERE a.account_fingerprint IS NOT NULL
        GROUP BY a.account_fingerprint HAVING COUNT(*)>1 ORDER BY employee_count DESC`, { type: QueryTypes.SELECT });
    },
    async listLiabilities(runId) {
      return db.query(`SELECT s.*,r.payroll_month,(s.amount-s.settled_amount) AS outstanding_amount
        FROM hr_payroll_liability_settlements s JOIN hr_payroll_runs r ON r.id=s.payroll_run_id
        WHERE (:runId IS NULL OR s.payroll_run_id=:runId) AND s.status<>'settled' ORDER BY s.due_date NULLS LAST,r.payroll_month`, {
        replacements: { runId: runId ?? null }, type: QueryTypes.SELECT
      });
    },
    async forecastLiabilities() {
      return db.query(`SELECT liability_type,SUM(amount-settled_amount) AS outstanding_total,MIN(due_date) AS next_due_date,COUNT(*)::int AS item_count
        FROM hr_payroll_liability_settlements WHERE status<>'settled' GROUP BY liability_type ORDER BY liability_type`, { type: QueryTypes.SELECT });
    },
    async setLiabilitySettlement(id, settledAmount, dueDate, reference) {
      const row = await db.query(`UPDATE hr_payroll_liability_settlements SET settled_amount=:settledAmount,due_date=COALESCE(:dueDate,due_date),reference=COALESCE(:reference,reference),
        status=CASE WHEN :settledAmount=amount THEN 'settled' WHEN :settledAmount>0 THEN 'partial' ELSE 'open' END,updated_at=now() WHERE id=:id RETURNING *`, {
        replacements: { id, settledAmount, dueDate: dueDate ?? null, reference: reference ?? null }, type: QueryTypes.SELECT, plain: true
      });
      if (!row) throw new AppError(404, 'HR_PAYROLL_LIABILITY_NOT_FOUND', 'Kewajiban payroll tidak ditemukan');
      return row;
    },
    async createPayrollCorrection(runId, input, actorId) {
      const totalDebit = input.lines.reduce((sum, line) => sum + Math.round(Number(line.debit || 0) * 100), 0);
      const totalCredit = input.lines.reduce((sum, line) => sum + Math.round(Number(line.credit || 0) * 100), 0);
      if (!input.lines.length || totalDebit !== totalCredit) throw new AppError(400, 'HR_CORRECTION_UNBALANCED', 'Baris koreksi harus seimbang dan memiliki nilai');
      const entry = await db.query("SELECT status FROM hr_payroll_finance_entries WHERE payroll_run_id=:runId", { replacements: { runId }, type: QueryTypes.SELECT, plain: true });
      if (!entry || !['posted','reversed'].includes(entry.status)) throw new AppError(409, 'HR_CORRECTION_PAYROLL_NOT_POSTED', 'Koreksi memerlukan payroll yang sudah pernah dijurnal');
      return db.query(`INSERT INTO hr_payroll_corrections(id,payroll_run_id,description,lines,reason,requested_by)
        VALUES(:id,:runId,:description,CAST(:lines AS jsonb),:reason,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), runId, description: input.description, lines: JSON.stringify(input.lines), reason: input.reason, actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listPayrollCorrections(runId) {
      return db.query(`SELECT c.*,r.payroll_month,u.name AS requester_name,du.name AS decider_name FROM hr_payroll_corrections c
        JOIN hr_payroll_runs r ON r.id=c.payroll_run_id
        LEFT JOIN users u ON u.id=c.requested_by LEFT JOIN users du ON du.id=c.decided_by
        WHERE (:runId IS NULL OR c.payroll_run_id=:runId) ORDER BY c.created_at DESC`, { replacements: { runId: runId ?? null }, type: QueryTypes.SELECT });
    },
    async decidePayrollCorrection(id, actorId, decision, decisionNote) {
      return db.transaction(async (transaction) => {
        const correction = await db.query('SELECT * FROM hr_payroll_corrections WHERE id=:id FOR UPDATE', { replacements: { id }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!correction) throw new AppError(404, 'HR_CORRECTION_NOT_FOUND', 'Koreksi payroll tidak ditemukan');
        if (correction.status !== 'pending') throw new AppError(409, 'HR_CORRECTION_PROCESSED', 'Koreksi payroll sudah diproses');
        if (correction.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui koreksi payroll sendiri');
        await db.query('UPDATE hr_payroll_corrections SET status=:status,decided_by=:actorId,decision_note=:note,decided_at=now(),updated_at=now() WHERE id=:id', {
          replacements: { id, actorId, note: decisionNote ?? null, status: decision }, transaction
        });
        return { ...correction, status: decision, decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async postPayrollCorrection(id, actorId) {
      return db.transaction(async (transaction) => {
        const correction = await db.query('SELECT * FROM hr_payroll_corrections WHERE id=:id FOR UPDATE', { replacements: { id }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!correction || correction.status !== 'approved') throw new AppError(409, 'HR_CORRECTION_NOT_APPROVED', 'Koreksi payroll harus disetujui sebelum diposting');
        const run = await db.query('SELECT payroll_month FROM hr_payroll_runs WHERE id=:id', { replacements: { id: correction.payroll_run_id }, type: QueryTypes.SELECT, plain: true, transaction });
        const closed = await db.query("SELECT id FROM accounting_periods WHERE status='closed' AND start_date<=:date AND end_date>=:date LIMIT 1", { replacements: { date: run.payroll_month }, type: QueryTypes.SELECT, plain: true, transaction });
        if (closed) throw new AppError(409, 'ACCOUNTING_PERIOD_CLOSED', 'Periode jurnal koreksi sudah ditutup');
        const lines = typeof correction.lines === 'string' ? JSON.parse(correction.lines) : correction.lines;
        const accounts = await db.query('SELECT id,code FROM accounting_accounts WHERE active=true AND code=ANY(:codes)', { replacements: { codes: [...new Set(lines.map((line) => line.accountCode))] }, type: QueryTypes.SELECT, transaction });
        const accountIds = new Map(accounts.map((account) => [account.code, account.id]));
        if (accountIds.size !== new Set(lines.map((line) => line.accountCode)).size) throw new AppError(400, 'HR_CORRECTION_ACCOUNT_INVALID', 'COA pada jurnal koreksi tidak aktif atau tidak ditemukan');
        const journalId = idGenerator();
        await db.query("INSERT INTO accounting_journals(id,entry_date,description,source_type,source_id,created_by) VALUES(:id,:date,:description,'hr_payroll_correction',:sourceId,:actorId)", {
          replacements: { id: journalId, date: run.payroll_month, description: correction.description, sourceId: correction.id, actorId }, transaction
        });
        for (const line of lines) await db.query(`INSERT INTO accounting_journal_lines(id,journal_id,account_id,description,debit,credit)
          VALUES(:id,:journalId,:accountId,:description,:debit,:credit)`, {
          replacements: { id: idGenerator(), journalId, accountId: accountIds.get(line.accountCode), description: line.description ?? correction.description, debit: line.debit ?? 0, credit: line.credit ?? 0 }, transaction
        });
        await db.query("UPDATE hr_payroll_corrections SET status='posted',journal_id=:journalId,updated_at=now() WHERE id=:id", { replacements: { id, journalId }, transaction });
        return { id, journalId, status: 'posted' };
      });
    },
    async requestPeriodReopen(month, reason, actorId) {
      return db.query(`INSERT INTO hr_payroll_period_reopen_requests(id,payroll_month,reason,requested_by) VALUES(:id,:month,:reason,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), month, reason, actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listPeriodReopenRequests() {
      return db.query(`SELECT p.*,u.name AS requester_name,du.name AS decider_name FROM hr_payroll_period_reopen_requests p
        LEFT JOIN users u ON u.id=p.requested_by LEFT JOIN users du ON du.id=p.decided_by ORDER BY p.created_at DESC`, { type: QueryTypes.SELECT });
    },
    async decidePeriodReopen(id, actorId, decision, decisionNote) {
      return db.transaction(async (transaction) => {
        const request = await db.query('SELECT * FROM hr_payroll_period_reopen_requests WHERE id=:id FOR UPDATE', { replacements: { id }, type: QueryTypes.SELECT, plain: true, transaction });
        if (!request) throw new AppError(404, 'HR_PERIOD_REOPEN_NOT_FOUND', 'Permintaan pembukaan kembali periode tidak ditemukan');
        if (request.status !== 'pending') throw new AppError(409, 'HR_PERIOD_REOPEN_PROCESSED', 'Permintaan sudah diproses');
        if (request.requested_by === actorId) throw new AppError(403, 'HR_SELF_APPROVAL', 'Pemohon tidak dapat menyetujui permintaannya sendiri');
        await db.query('UPDATE hr_payroll_period_reopen_requests SET status=:decision,decided_by=:actorId,decision_note=:note,decided_at=now() WHERE id=:id', { replacements: { id, decision, actorId, note: decisionNote ?? null }, transaction });
        if (decision === 'approved') await db.query("UPDATE hr_payroll_close_checklists SET status='open',locked_by=NULL,locked_at=NULL,updated_at=now() WHERE payroll_month=:month", { replacements: { month: request.payroll_month }, transaction });
        return { ...request, status: decision, decided_by: actorId, decision_note: decisionNote ?? null };
      });
    },
    async laborCostAnalytics(from, to) {
      return db.query(`WITH attendance_hours AS (
        SELECT employee_id,date_trunc('month',attendance_date)::date AS payroll_month,
          SUM(CASE WHEN check_in_at IS NOT NULL AND check_out_at IS NOT NULL THEN EXTRACT(EPOCH FROM (check_out_at-check_in_at))/3600 ELSE 0 END) AS worked_hours,
          COUNT(*) FILTER(WHERE check_in_at IS NOT NULL AND check_out_at IS NOT NULL)::int AS recorded_days,
          COUNT(*) FILTER(WHERE status='absent')::int AS absences
        FROM hr_attendance_records GROUP BY employee_id,date_trunc('month',attendance_date)::date
      )
      SELECT r.payroll_month,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,e.department,
        COALESCE(e.cost_center_code,e.department) AS cost_center_code,COUNT(DISTINCT e.id)::int AS headcount,
        SUM(l.gross_pay+l.bpjs_employer_total) AS labor_cost,SUM(l.overtime_pay) AS overtime_cost,
        SUM(l.unpaid_absence_deduction) AS absence_deduction,SUM(COALESCE(a.absences,0))::int AS absence_days,
        SUM(COALESCE(a.worked_hours,0)) AS worked_hours,
        CASE WHEN SUM(COALESCE(a.worked_hours,0))>0 THEN SUM(l.gross_pay+l.bpjs_employer_total)/SUM(a.worked_hours) ELSE NULL END AS labor_cost_per_hour
        FROM hr_payroll_runs r JOIN hr_payroll_lines l ON l.payroll_run_id=r.id JOIN hr_employees e ON e.id=l.employee_id
        LEFT JOIN attendance_hours a ON a.employee_id=e.id AND a.payroll_month=r.payroll_month
        WHERE r.status='approved' AND r.payroll_month BETWEEN :from AND :to
        GROUP BY r.payroll_month,e.branch_code,e.department,e.cost_center_code ORDER BY r.payroll_month,e.branch_code,e.department`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async shiftCoverage(from, to) {
      return db.query(`SELECT s.work_date,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,e.department,COUNT(*)::int AS planned_shifts,
        COUNT(a.id)::int AS attendance_records,COUNT(*) FILTER(WHERE a.status='absent')::int AS absences,
        GREATEST(COUNT(*)-COUNT(a.id),0)::int AS uncovered_shifts
        FROM hr_shift_assignments s JOIN hr_employees e ON e.id=s.employee_id LEFT JOIN hr_attendance_records a
        ON a.employee_id=s.employee_id AND a.attendance_date=s.work_date
        WHERE s.work_date BETWEEN :from AND :to GROUP BY s.work_date,e.branch_code,e.department ORDER BY s.work_date,e.branch_code,e.department`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async shiftBudgetWarnings(from, to) {
      return db.query(`WITH scheduled AS (
        SELECT date_trunc('month',s.work_date)::date AS payroll_month,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,e.department,
          COALESCE(e.cost_center_code,e.department,'UNASSIGNED') AS cost_center_code,
          SUM((e.monthly_base_salary/173.0)*GREATEST(0,EXTRACT(EPOCH FROM (sh.end_time-sh.start_time))/3600+CASE WHEN sh.end_time<sh.start_time THEN 24 ELSE 0 END-sh.break_minutes/60.0)) AS estimated_shift_cost,
          COUNT(*)::int AS planned_shifts
        FROM hr_shift_assignments s JOIN hr_employees e ON e.id=s.employee_id JOIN hr_shift_templates sh ON sh.id=s.shift_id
        WHERE s.work_date BETWEEN :from AND :to AND e.status='active'
        GROUP BY date_trunc('month',s.work_date)::date,e.branch_code,e.department,e.cost_center_code
      )
      SELECT s.*,b.payroll_budget,COALESCE(s.estimated_shift_cost-b.payroll_budget,0) AS variance,
        (b.id IS NOT NULL AND s.estimated_shift_cost>b.payroll_budget) AS over_budget
      FROM scheduled s LEFT JOIN hr_workforce_budgets b ON b.period_start<=s.payroll_month AND b.period_end>=s.payroll_month
        AND b.branch_code=s.branch_code AND b.department=s.department AND b.cost_center_code=s.cost_center_code
      ORDER BY s.payroll_month,s.branch_code,s.department`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async turnoverAnalytics(from, to) {
      return db.query(`SELECT department,COUNT(*) FILTER(WHERE hire_date BETWEEN :from AND :to)::int AS hires,
        COUNT(*) FILTER(WHERE termination_date BETWEEN :from AND :to)::int AS terminations,
        COUNT(*) FILTER(WHERE status='active')::int AS current_headcount FROM hr_employees
        GROUP BY department ORDER BY department`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async recruitmentAnalytics(from, to) {
      return db.query(`SELECT o.id,o.title,o.department,o.status,o.approved_budget,o.actual_cost,o.opening_date,o.closing_date,
        COUNT(c.id)::int AS candidates,COUNT(c.id) FILTER(WHERE c.stage='hired')::int AS hired,
        AVG(EXTRACT(EPOCH FROM (c.hired_at-o.opening_date))/86400) FILTER(WHERE c.stage='hired' AND c.hired_at IS NOT NULL) AS average_days_to_fill
        FROM hr_job_openings o LEFT JOIN hr_candidates c ON c.opening_id=o.id
        WHERE o.opening_date BETWEEN :from AND :to GROUP BY o.id ORDER BY o.opening_date DESC`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async trainingCostAnalytics(from, to) {
      return db.query(`SELECT p.id,p.title,p.start_date,p.end_date,p.budget_amount,p.actual_cost,COUNT(e.id)::int AS enrollment_count,
        COUNT(e.id) FILTER(WHERE e.status='completed')::int AS completed_count,
        CASE WHEN COUNT(e.id)>0 THEN p.actual_cost/COUNT(e.id) ELSE 0 END AS cost_per_employee
        FROM hr_training_programs p LEFT JOIN hr_training_enrollments e ON e.program_id=p.id
        WHERE p.start_date BETWEEN :from AND :to GROUP BY p.id ORDER BY p.start_date DESC`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async trainingKpiImpact(from, to) {
      return db.query(`SELECT p.id,p.title,COUNT(DISTINCT en.employee_id)::int AS employees,
        AVG(post.score) AS average_kpi_after,AVG(pre.score) AS average_kpi_before,
        AVG(post.score)-AVG(pre.score) AS average_score_change
        FROM hr_training_programs p JOIN hr_training_enrollments en ON en.program_id=p.id AND en.status='completed'
        LEFT JOIN LATERAL (SELECT AVG(k.score) AS score FROM hr_kpi_reviews k WHERE k.employee_id=en.employee_id AND k.status='approved'
          AND k.period_end>en.completion_date AND k.period_end<=en.completion_date+INTERVAL '180 days') post ON true
        LEFT JOIN LATERAL (SELECT AVG(k.score) AS score FROM hr_kpi_reviews k WHERE k.employee_id=en.employee_id AND k.status='approved'
          AND k.period_end BETWEEN en.completion_date-INTERVAL '180 days' AND en.completion_date) pre ON true
        WHERE en.completion_date BETWEEN :from AND :to GROUP BY p.id ORDER BY p.title`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async overtimePatterns(from, to) {
      return db.query(`SELECT e.id AS employee_id,e.employee_code,e.full_name,e.department,COALESCE(e.branch_code,'UNASSIGNED') AS branch_code,
        COUNT(o.id)::int AS overtime_days,SUM(o.hours) AS overtime_hours,COUNT(DISTINCT date_trunc('month',o.work_date))::int AS months_with_overtime,
        AVG(o.hours) AS average_hours_per_request
        FROM hr_overtime_requests o JOIN hr_employees e ON e.id=o.employee_id WHERE o.status='approved' AND o.work_date BETWEEN :from AND :to
        GROUP BY e.id HAVING COUNT(o.id)>=4 OR COUNT(DISTINCT date_trunc('month',o.work_date))>=3 ORDER BY overtime_hours DESC`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async forecastPayrollCost() {
      return db.query(`WITH recent AS (SELECT r.payroll_month,r.employee_count,r.gross_total,r.deduction_total,r.net_total,
        COALESCE(SUM(l.bpjs_employer_total),0) AS employer_contributions
        FROM hr_payroll_runs r LEFT JOIN hr_payroll_lines l ON l.payroll_run_id=r.id WHERE r.status='approved'
        GROUP BY r.id ORDER BY r.payroll_month DESC LIMIT 3)
        SELECT COUNT(*)::int AS history_months,AVG(employee_count) AS projected_headcount,
          AVG(gross_total+employer_contributions) AS projected_labor_cost,AVG(net_total) AS projected_net_pay,
          AVG(deduction_total) AS projected_deductions,MAX(payroll_month) AS latest_period FROM recent`, { type: QueryTypes.SELECT, plain: true });
    },
    async expiringHrDocuments(withinDays = 60) {
      return db.query(`SELECT 'employee_document' AS source,d.id,d.employee_id,e.employee_code,e.full_name,d.title AS name,d.expiry_date AS expires_at
        FROM hr_employee_documents d JOIN hr_employees e ON e.id=d.employee_id WHERE d.status='active' AND d.expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + (:days * INTERVAL '1 day')
        UNION ALL SELECT 'tax_document',d.id,d.employee_id,e.employee_code,e.full_name,d.document_type,d.expires_at
        FROM hr_employee_tax_documents d JOIN hr_employees e ON e.id=d.employee_id WHERE d.status='active' AND d.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE + (:days * INTERVAL '1 day')
        UNION ALL SELECT 'credential',d.id,d.employee_id,e.employee_code,e.full_name,d.credential_name,d.expires_at
        FROM hr_employee_credentials d JOIN hr_employees e ON e.id=d.employee_id WHERE d.status='active' AND d.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE + (:days * INTERVAL '1 day')
        ORDER BY expires_at`, { replacements: { days: withinDays }, type: QueryTypes.SELECT });
    },
    async expenseAnalytics(from, to) {
      return db.query(`SELECT date_trunc('month',c.expense_date)::date AS period,COALESCE(c.branch_code,e.branch_code,'UNASSIGNED') AS branch_code,
        COALESCE(c.cost_center_code,e.cost_center_code,e.department) AS cost_center_code,c.category,COUNT(*)::int AS claim_count,
        SUM(c.amount) AS total_amount,COUNT(*) FILTER(WHERE c.status='paid')::int AS paid_count
        FROM hr_expense_claims c JOIN hr_employees e ON e.id=c.employee_id WHERE c.expense_date BETWEEN :from AND :to
        GROUP BY period,c.branch_code,e.branch_code,c.cost_center_code,e.cost_center_code,e.department,c.category ORDER BY period DESC,total_amount DESC`, { replacements: { from, to }, type: QueryTypes.SELECT });
    },
    async setRecruitmentBudget(openingId, approvedBudget, actualCost) {
      const row = await db.query('UPDATE hr_job_openings SET approved_budget=:approvedBudget,actual_cost=:actualCost,updated_at=now() WHERE id=:openingId RETURNING *', { replacements: { openingId, approvedBudget, actualCost }, type: QueryTypes.SELECT, plain: true });
      if (!row) throw new AppError(404, 'HR_OPENING_NOT_FOUND', 'Lowongan tidak ditemukan');
      return row;
    },
    async setTrainingCost(programId, budgetAmount, actualCost) {
      const row = await db.query('UPDATE hr_training_programs SET budget_amount=:budgetAmount,actual_cost=:actualCost,updated_at=now() WHERE id=:programId RETURNING *', {
        replacements: { programId, budgetAmount, actualCost }, type: QueryTypes.SELECT, plain: true
      });
      if (!row) throw new AppError(404, 'HR_TRAINING_PROGRAM_NOT_FOUND', 'Program pelatihan tidak ditemukan');
      return row;
    },
    async listExpensePolicies() {
      return db.query('SELECT * FROM hr_expense_policies ORDER BY active DESC,category,department,job_title,effective_from DESC', { type: QueryTypes.SELECT });
    },
    async saveExpensePolicy(input, actorId) {
      return db.query(`INSERT INTO hr_expense_policies(id,category,department,job_title,max_amount,monthly_limit,requires_receipt,effective_from,effective_to,expense_account_code,created_by)
        VALUES(:id,:category,:department,:jobTitle,:maxAmount,:monthlyLimit,:requiresReceipt,:effectiveFrom,:effectiveTo,:expenseAccountCode,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, department: input.department || null, jobTitle: input.jobTitle || null,
          monthlyLimit: input.monthlyLimit ?? null, effectiveTo: input.effectiveTo ?? null, expenseAccountCode: input.expenseAccountCode ?? null, actorId },
        type: QueryTypes.SELECT, plain: true
      });
    },
    async listExpenseApprovalTiers() {
      return db.query('SELECT * FROM hr_expense_approval_tiers WHERE active=true ORDER BY min_amount,step', { type: QueryTypes.SELECT });
    },
    async saveExpenseApprovalTier(input) {
      return db.query(`INSERT INTO hr_expense_approval_tiers(id,min_amount,max_amount,approver_role,step) VALUES(:id,:minAmount,:maxAmount,:approverRole,:step) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, maxAmount: input.maxAmount ?? null }, type: QueryTypes.SELECT, plain: true
      });
    },
    async createTravelAdvance(input, actorId) {
      const employee = await db.query('SELECT id,job_title FROM hr_employees WHERE id=:employeeId', { replacements: { employeeId: input.employeeId }, type: QueryTypes.SELECT, plain: true });
      if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      const policy = await db.query(`SELECT * FROM hr_travel_policies WHERE active=true AND effective_from<=:startDate
        AND (effective_to IS NULL OR effective_to>=:startDate) AND (role_code IS NULL OR role_code=:jobTitle)
        AND (destination_region IS NULL OR destination_region=:destination)
        ORDER BY (role_code IS NOT NULL)::int DESC,(destination_region IS NOT NULL)::int DESC LIMIT 1`, {
        replacements: { startDate: input.startDate, jobTitle: employee.job_title, destination: input.destination }, type: QueryTypes.SELECT, plain: true
      });
      if (policy) {
        const days = Math.floor((Date.parse(`${input.endDate}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86400000) + 1;
        if (Number(input.amount) > Number(policy.daily_limit) * days) throw new AppError(400, 'HR_TRAVEL_POLICY_LIMIT', 'Uang muka melebihi batas kebijakan perjalanan dinas');
      }
      return db.query(`INSERT INTO hr_travel_advances(id,employee_id,purpose,destination,start_date,end_date,amount,created_by)
        VALUES(:id,:employeeId,:purpose,:destination,:startDate,:endDate,:amount,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listTravelAdvances(status = 'all') {
      return db.query(`SELECT a.*,e.employee_code,e.full_name,e.department FROM hr_travel_advances a JOIN hr_employees e ON e.id=a.employee_id
        ${status === 'all' ? '' : 'WHERE a.status=:status'} ORDER BY a.start_date DESC`, { replacements: { status }, type: QueryTypes.SELECT });
    },
    async decideTravelAdvance(id, actorId, decision) {
      const transition = { approved: ['pending','approved'], rejected: ['pending','rejected'], paid: ['approved','paid'] }[decision];
      const row = await db.query(`UPDATE hr_travel_advances SET status=:to,
        approved_by=CASE WHEN :to='approved' THEN :actorId ELSE approved_by END,
        paid_at=CASE WHEN :to='paid' THEN now() ELSE paid_at END,updated_at=now()
        WHERE id=:id AND status=:from AND created_by IS DISTINCT FROM :actorId RETURNING *`, { replacements: { id, actorId, from: transition[0], to: transition[1] }, type: QueryTypes.SELECT, plain: true });
      if (!row) throw new AppError(409, 'HR_TRAVEL_ADVANCE_INVALID_STATE', 'Uang muka perjalanan tidak dapat diproses pada status saat ini');
      return row;
    },
    async settleTravelAdvance(id, accountedAmount, returnedAmount, notes) {
      const row = await db.query(`UPDATE hr_travel_advances SET accounted_amount=:accountedAmount,returned_amount=:returnedAmount,notes=:notes,
        status=CASE WHEN :accountedAmount+:returnedAmount>=amount THEN 'settled' ELSE 'accounting' END,updated_at=now()
        WHERE id=:id AND status IN ('paid','accounting') AND :accountedAmount+:returnedAmount<=amount RETURNING *`, {
        replacements: { id, accountedAmount, returnedAmount, notes: notes ?? null }, type: QueryTypes.SELECT, plain: true
      });
      if (!row) throw new AppError(409, 'HR_TRAVEL_ADVANCE_BALANCE_INVALID', 'Pertanggungjawaban harus sesuai nilai uang muka');
      return row;
    },
    async createEmployeeLoan(input, actorId) {
      return db.query(`INSERT INTO hr_employee_loans(id,employee_id,principal,balance,installment_amount,start_month,reason,created_by)
        VALUES(:id,:employeeId,:principal,:principal,:installmentAmount,:startMonth,:reason,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listEmployeeLoans(status = 'all') {
      return db.query(`SELECT l.*,e.employee_code,e.full_name,e.department FROM hr_employee_loans l JOIN hr_employees e ON e.id=l.employee_id
        ${status === 'all' ? '' : 'WHERE l.status=:status'} ORDER BY l.created_at DESC`, { replacements: { status }, type: QueryTypes.SELECT });
    },
    async decideEmployeeLoan(id, actorId, decision) {
      const status = decision === 'approved' ? 'active' : 'cancelled';
      const row = await db.query("UPDATE hr_employee_loans SET status=:status,approved_by=:actorId,updated_at=now() WHERE id=:id AND status='pending' AND created_by IS DISTINCT FROM :actorId RETURNING *", {
        replacements: { id, status, actorId }, type: QueryTypes.SELECT, plain: true
      });
      if (!row) throw new AppError(409, 'HR_EMPLOYEE_LOAN_INVALID_STATE', 'Pinjaman karyawan sudah diproses');
      return row;
    },
    async listBenefitPlans() { return db.query('SELECT * FROM hr_benefit_plans ORDER BY active DESC,name', { type: QueryTypes.SELECT }); },
    async createBenefitPlan(input, actorId) {
      return db.query(`INSERT INTO hr_benefit_plans(id,code,name,category,eligibility,employer_cost,employee_cost,created_by)
        VALUES(:id,:code,:name,:category,CAST(:eligibility AS jsonb),:employerCost,:employeeCost,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, eligibility: JSON.stringify(input.eligibility ?? {}), actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listEmployeeBenefits() {
      return db.query(`SELECT b.*,e.employee_code,e.full_name,p.code AS plan_code,p.name AS plan_name,p.category,p.employer_cost,p.employee_cost
        FROM hr_employee_benefits b JOIN hr_employees e ON e.id=b.employee_id JOIN hr_benefit_plans p ON p.id=b.benefit_plan_id ORDER BY b.status,e.employee_code`, { type: QueryTypes.SELECT });
    },
    async enrollEmployeeBenefit(input, actorId) {
      return db.query(`INSERT INTO hr_employee_benefits(id,employee_id,benefit_plan_id,dependent_count,effective_from,metadata,created_by)
        VALUES(:id,:employeeId,:benefitPlanId,:dependentCount,:effectiveFrom,CAST(:metadata AS jsonb),:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, metadata: JSON.stringify(input.metadata ?? {}), actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async createBenefitInvoice(input, actorId) {
      const expected = await db.query(`SELECT COALESCE(SUM(p.employer_cost+p.employee_cost),0) AS total FROM hr_employee_benefits b
        JOIN hr_benefit_plans p ON p.id=b.benefit_plan_id WHERE b.benefit_plan_id=:planId AND b.status='active'
        AND b.effective_from<=:periodEnd AND (b.effective_to IS NULL OR b.effective_to>=:periodStart)`, {
        replacements: { planId: input.benefitPlanId, periodStart: input.periodStart, periodEnd: input.periodEnd }, type: QueryTypes.SELECT, plain: true
      });
      const expectedAmount = Number(expected.total);
      return db.query(`INSERT INTO hr_benefit_invoices(id,benefit_plan_id,period_start,period_end,vendor_reference,expected_amount,billed_amount,status,created_by)
        VALUES(:id,:planId,:periodStart,:periodEnd,:reference,:expectedAmount,:billedAmount,:status,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), planId: input.benefitPlanId, periodStart: input.periodStart, periodEnd: input.periodEnd,
          reference: input.vendorReference, expectedAmount, billedAmount: input.billedAmount,
          status: Math.abs(expectedAmount-Number(input.billedAmount)) < 0.01 ? 'matched' : 'exception', actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listBenefitInvoices() {
      return db.query(`SELECT i.*,p.code AS plan_code,p.name AS plan_name FROM hr_benefit_invoices i JOIN hr_benefit_plans p ON p.id=i.benefit_plan_id ORDER BY i.period_start DESC`, { type: QueryTypes.SELECT });
    },
    async markBenefitInvoicePaid(id, reference) {
      const row = await db.query("UPDATE hr_benefit_invoices SET paid=true,paid_reference=:reference,updated_at=now() WHERE id=:id AND status='matched' RETURNING *", {
        replacements: { id, reference: reference ?? null }, type: QueryTypes.SELECT, plain: true
      });
      if (!row) throw new AppError(409, 'HR_BENEFIT_INVOICE_UNMATCHED', 'Invoice harus direkonsiliasi sebelum ditandai lunas');
      return row;
    },
    async listTaxDocuments(employeeId = null) {
      return db.query(`SELECT d.*,e.employee_code,e.full_name FROM hr_employee_tax_documents d JOIN hr_employees e ON e.id=d.employee_id
        WHERE (:employeeId IS NULL OR d.employee_id=:employeeId) ORDER BY d.expires_at NULLS LAST`, { replacements: { employeeId }, type: QueryTypes.SELECT });
    },
    async createTaxDocument(input, actorId) {
      return db.query(`INSERT INTO hr_employee_tax_documents(id,employee_id,document_type,document_number,document_date,expires_at,storage_key,uploaded_by)
        VALUES(:id,:employeeId,:documentType,:documentNumber,:documentDate,:expiresAt,:storageKey,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, documentNumber: input.documentNumber ?? null, documentDate: input.documentDate ?? null,
          expiresAt: input.expiresAt ?? null, storageKey: input.storageKey ?? null, actorId }, type: QueryTypes.SELECT, plain: true
      });
    },
    async listTravelPolicies() { return db.query('SELECT * FROM hr_travel_policies ORDER BY active DESC,effective_from DESC', { type: QueryTypes.SELECT }); },
    async saveTravelPolicy(input, actorId) {
      return db.query(`INSERT INTO hr_travel_policies(id,role_code,destination_region,daily_limit,requires_receipts,effective_from,effective_to,created_by)
        VALUES(:id,:roleCode,:destinationRegion,:dailyLimit,:requiresReceipts,:effectiveFrom,:effectiveTo,:actorId) RETURNING *`, {
        replacements: { id: idGenerator(), ...input, roleCode: input.roleCode || null, destinationRegion: input.destinationRegion || null,
          effectiveTo: input.effectiveTo ?? null, actorId }, type: QueryTypes.SELECT, plain: true
      });
    }
  };
}

export const hrisFinancialOperationsService = createHrisFinancialOperationsService();
