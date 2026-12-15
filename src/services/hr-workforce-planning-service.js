import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createHrWorkforcePlanningService(db = sequelize) {
  async function employeeForUser(userId, transaction, { required = true } = {}) {
    const [employee] = await db.query(`SELECT id, full_name AS "fullName" FROM hr_employees WHERE user_id = :userId AND status = 'active'`, {
      replacements: { userId }, type: QueryTypes.SELECT, transaction
    });
    if (!employee && required) throw new AppError(404, 'HR_EMPLOYEE_PROFILE_NOT_FOUND', 'Profil karyawan aktif tidak ditemukan');
    return employee;
  }

  async function listSchedule({ from, to, branchId }) {
    return db.query(`SELECT a.id, a.work_date AS "workDate", a.branch_id AS "branchId",
      b.code AS "branchCode", b.name AS "branchName", a.employee_id AS "employeeId",
      e.employee_code AS "employeeCode", e.full_name AS "employeeName", s.id AS "shiftId",
      s.name AS "shiftName", s.start_time AS "startTime", s.end_time AS "endTime", a.notes
      FROM hr_shift_assignments a JOIN hr_employees e ON e.id = a.employee_id
      JOIN hr_shift_templates s ON s.id = a.shift_id JOIN store_branches b ON b.id = a.branch_id
      WHERE a.work_date BETWEEN :from AND :to AND (CAST(:branchId AS uuid) IS NULL OR a.branch_id = :branchId)
      ORDER BY a.work_date, b.code, s.start_time, e.full_name`, {
      replacements: { from, to, branchId: branchId || null }, type: QueryTypes.SELECT
    });
  }

  async function setRequirement(input, userId) {
    const [row] = await db.query(`INSERT INTO hr_shift_staffing_requirements
      (id, branch_id, shift_id, day_of_week, required_count, updated_by)
      VALUES (:id, :branchId, :shiftId, :dayOfWeek, :requiredCount, :userId)
      ON CONFLICT (branch_id, shift_id, day_of_week) DO UPDATE SET
        required_count = EXCLUDED.required_count, updated_by = EXCLUDED.updated_by, updated_at = now()
      RETURNING id, branch_id AS "branchId", shift_id AS "shiftId", day_of_week AS "dayOfWeek",
        required_count AS "requiredCount", updated_at AS "updatedAt"`, {
      replacements: { id: randomUUID(), ...input, userId }, type: QueryTypes.SELECT
    });
    return row;
  }

  async function listRequirements(branchId) {
    return db.query(`SELECT r.id, r.branch_id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
      r.shift_id AS "shiftId", s.name AS "shiftName", r.day_of_week AS "dayOfWeek",
      r.required_count AS "requiredCount"
      FROM hr_shift_staffing_requirements r JOIN store_branches b ON b.id = r.branch_id
      JOIN hr_shift_templates s ON s.id = r.shift_id
      WHERE (CAST(:branchId AS uuid) IS NULL OR r.branch_id = :branchId)
      ORDER BY b.code, r.day_of_week, s.start_time`, {
      replacements: { branchId: branchId || null }, type: QueryTypes.SELECT
    });
  }

  async function coverageReport({ from, to, branchId }) {
    return db.query(`WITH days AS (
        SELECT generate_series(CAST(:from AS date), CAST(:to AS date), interval '1 day')::date AS work_date
      )
      SELECT d.work_date AS "workDate", r.branch_id AS "branchId", b.code AS "branchCode",
        b.name AS "branchName", s.id AS "shiftId", s.name AS "shiftName",
        r.required_count AS "requiredCount",
        COUNT(DISTINCT a.employee_id) AS "scheduledCount",
        COUNT(DISTINCT a.employee_id) FILTER (WHERE l.id IS NOT NULL) AS "leaveCount",
        COUNT(DISTINCT a.employee_id) FILTER (WHERE ar.check_in_at IS NOT NULL OR ar.status IN ('present', 'late')) AS "attendedCount",
        GREATEST(r.required_count - COUNT(DISTINCT a.employee_id), 0) AS "scheduleGap",
        GREATEST(r.required_count - (COUNT(DISTINCT a.employee_id) - COUNT(DISTINCT a.employee_id) FILTER (WHERE l.id IS NOT NULL)), 0) AS "leaveCoverageGap",
        GREATEST(r.required_count - COUNT(DISTINCT a.employee_id) FILTER (WHERE ar.check_in_at IS NOT NULL OR ar.status IN ('present', 'late')), 0) AS "attendanceGap"
      FROM days d JOIN hr_shift_staffing_requirements r ON r.day_of_week = EXTRACT(DOW FROM d.work_date)::int
      JOIN store_branches b ON b.id = r.branch_id JOIN hr_shift_templates s ON s.id = r.shift_id
      LEFT JOIN hr_shift_assignments a ON a.branch_id = r.branch_id AND a.shift_id = r.shift_id AND a.work_date = d.work_date
      LEFT JOIN hr_attendance_records ar ON ar.shift_assignment_id = a.id
      LEFT JOIN hr_leave_requests l ON l.employee_id = a.employee_id AND l.status = 'approved'
        AND d.work_date BETWEEN l.start_date AND l.end_date
      WHERE (:branchId::uuid IS NULL OR r.branch_id = :branchId)
      GROUP BY d.work_date, r.branch_id, b.code, b.name, s.id, s.name, s.start_time, r.required_count
      ORDER BY d.work_date, b.code, s.start_time`, {
      replacements: { from, to, branchId: branchId || null }, type: QueryTypes.SELECT
    });
  }

  async function createShiftAssignment(input, userId) {
    const [employee] = await db.query(`SELECT id FROM hr_employees WHERE id = :employeeId AND status = 'active'`, {
      replacements: { employeeId: input.employeeId }, type: QueryTypes.SELECT
    });
    if (!employee) throw new AppError(404, 'HR_EMPLOYEE_NOT_FOUND', 'Karyawan aktif tidak ditemukan');
    const [row] = await db.query(`INSERT INTO hr_shift_assignments
      (id, employee_id, shift_id, branch_id, work_date, notes, assigned_by)
      VALUES (:id, :employeeId, :shiftId, :branchId, :workDate, :notes, :userId)
      ON CONFLICT (employee_id, work_date) DO UPDATE SET shift_id = EXCLUDED.shift_id,
        branch_id = EXCLUDED.branch_id, notes = EXCLUDED.notes, assigned_by = EXCLUDED.assigned_by
      RETURNING id, employee_id AS "employeeId", shift_id AS "shiftId", branch_id AS "branchId",
        work_date AS "workDate", notes`, {
      replacements: { id: randomUUID(), ...input, notes: input.notes ?? null, userId }, type: QueryTypes.SELECT
    });
    return row;
  }

  async function generateRecurringRoster(input, userId) {
    const branch = await db.query(`SELECT id FROM store_branches WHERE id=:branchId AND active=true`, {
      replacements: { branchId: input.branchId }, type: QueryTypes.SELECT
    }).then((rows) => rows[0]);
    if (!branch) throw new AppError(404, 'HR_BRANCH_NOT_FOUND', 'Cabang aktif tidak ditemukan');
    const employees = await db.query(`SELECT id, employee_code AS "employeeCode" FROM hr_employees WHERE status='active' ORDER BY employee_code`, {
      type: QueryTypes.SELECT
    });
    const shifts = await db.query(`SELECT id, name FROM hr_shift_templates WHERE active=true AND name LIKE 'Kantor 24 Jam - %' ORDER BY start_time, name`, {
      type: QueryTypes.SELECT
    });
    if (!employees.length) throw new AppError(409, 'HR_NO_ACTIVE_EMPLOYEES', 'Tidak ada karyawan aktif untuk dijadwalkan');
    if (shifts.length !== 3) throw new AppError(409, 'HR_24H_SHIFTS_NOT_CONFIGURED', 'Tiga template shift kantor 24 jam belum tersedia');

    const dayCount = Number(input.weeks) * 7;
    const startDate = new Date(`${input.startDate}T00:00:00.000Z`);
    const dates = Array.from({ length: dayCount }, (_, index) => {
      const date = new Date(startDate);
      date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    });
    const leaveRows = await db.query(`SELECT employee_id AS "employeeId", start_date::text AS "startDate", end_date::text AS "endDate"
      FROM hr_leave_requests WHERE status='approved' AND start_date<=:endDate AND end_date>=:startDate`, {
      replacements: { startDate: dates[0], endDate: dates.at(-1) }, type: QueryTypes.SELECT
    });
    const leaveByEmployee = new Map();
    for (const leave of leaveRows) {
      const employeeLeaves = leaveByEmployee.get(leave.employeeId) ?? new Set();
      dates.filter((date) => date >= leave.startDate && date <= leave.endDate).forEach((date) => employeeLeaves.add(date));
      leaveByEmployee.set(leave.employeeId, employeeLeaves);
    }
    const values = [];
    const replacements = {};
    for (const [employeeIndex, employee] of employees.entries()) {
      const shift = shifts[employeeIndex % shifts.length];
      for (const [dayIndex, workDate] of dates.entries()) {
        if ((dayIndex % 7 + employeeIndex) % 7 < 2 || leaveByEmployee.get(employee.id)?.has(workDate)) continue;
        const suffix = values.length;
        const row = {
          id: randomUUID(), employeeId: employee.id, shiftId: shift.id, branchId: input.branchId,
          workDate, userId, notes: 'Roster berulang kantor 24 jam; 5 hari kerja dan 2 hari libur.'
        };
        for (const [key, value] of Object.entries(row)) replacements[`${key}_${suffix}`] = value;
        values.push(`(:id_${suffix}, :employeeId_${suffix}, :shiftId_${suffix}, :branchId_${suffix}, CAST(:workDate_${suffix} AS date), :userId_${suffix}, :notes_${suffix})`);
      }
    }
    if (!values.length) throw new AppError(409, 'HR_EMPTY_RECURRING_ROSTER', 'Tidak ada jadwal yang dapat dibuat pada rentang ini');
    const created = await db.query(`INSERT INTO hr_shift_assignments
      (id, employee_id, shift_id, branch_id, work_date, assigned_by, notes)
      VALUES ${values.join(',')}
      ON CONFLICT (employee_id, work_date) DO NOTHING RETURNING id`, {
      replacements, type: QueryTypes.SELECT
    });
    const requirementValues = [];
    const requirementReplacements = {};
    for (const shift of shifts) {
      for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
        const suffix = requirementValues.length;
        requirementReplacements[`id_${suffix}`] = randomUUID();
        requirementReplacements[`branchId_${suffix}`] = input.branchId;
        requirementReplacements[`shiftId_${suffix}`] = shift.id;
        requirementReplacements[`dayOfWeek_${suffix}`] = dayOfWeek;
        requirementReplacements[`requiredCount_${suffix}`] = input.minimumStaffPerShift ?? 1;
        requirementReplacements[`userId_${suffix}`] = userId;
        requirementValues.push(`(:id_${suffix}, :branchId_${suffix}, :shiftId_${suffix}, :dayOfWeek_${suffix}, :requiredCount_${suffix}, :userId_${suffix})`);
      }
    }
    const requirements = await db.query(`INSERT INTO hr_shift_staffing_requirements
      (id, branch_id, shift_id, day_of_week, required_count, updated_by)
      VALUES ${requirementValues.join(',')}
      ON CONFLICT (branch_id, shift_id, day_of_week) DO NOTHING RETURNING id`, {
      replacements: requirementReplacements, type: QueryTypes.SELECT
    });
    const preserved = values.length - created.length;
    return { branchId: input.branchId, startDate: dates[0], endDate: dates.at(-1), weeks: Number(input.weeks), scheduledCount: created.length, preservedExistingCount: preserved, activeEmployeeCount: employees.length, minimumStaffPerShift: input.minimumStaffPerShift ?? 1, staffingRequirementsCreated: requirements.length };
  }

  async function listMySchedule(userId, { from, to }) {
    const employee = await employeeForUser(userId, undefined, { required: false });
    if (!employee) return [];
    return db.query(`SELECT a.id, a.work_date AS "workDate", a.branch_id AS "branchId",
      b.code AS "branchCode", b.name AS "branchName", s.id AS "shiftId", s.name AS "shiftName",
      s.start_time AS "startTime", s.end_time AS "endTime"
      FROM hr_shift_assignments a JOIN store_branches b ON b.id = a.branch_id
      JOIN hr_shift_templates s ON s.id = a.shift_id
      WHERE a.employee_id = :employeeId AND a.work_date BETWEEN :from AND :to
        AND a.work_date >= CURRENT_DATE ORDER BY a.work_date, s.start_time`, {
      replacements: { employeeId: employee.id, from, to }, type: QueryTypes.SELECT
    });
  }

  async function listSwapOptions(userId, { from, to }) {
    const employee = await employeeForUser(userId, undefined, { required: false });
    if (!employee) return [];
    return db.query(`SELECT own.id AS "requesterAssignmentId", own.work_date AS "workDate",
      own.branch_id AS "branchId", branch.code AS "branchCode", ownShift.name AS "requesterShift",
      target.id AS "targetAssignmentId", targetEmployee.full_name AS "targetName",
      targetEmployee.employee_code AS "targetEmployeeCode", targetShift.name AS "targetShift"
      FROM hr_shift_assignments own
      JOIN hr_shift_assignments target ON target.branch_id = own.branch_id AND target.work_date = own.work_date
        AND target.employee_id <> own.employee_id
      JOIN hr_employees targetEmployee ON targetEmployee.id = target.employee_id AND targetEmployee.status = 'active'
      JOIN hr_shift_templates ownShift ON ownShift.id = own.shift_id
      JOIN hr_shift_templates targetShift ON targetShift.id = target.shift_id
      JOIN store_branches branch ON branch.id = own.branch_id
      WHERE own.employee_id = :employeeId AND own.work_date BETWEEN :from AND :to
        AND own.work_date >= CURRENT_DATE
        AND NOT EXISTS (SELECT 1 FROM hr_attendance_records ar WHERE ar.shift_assignment_id IN (own.id, target.id) AND ar.check_in_at IS NOT NULL)
      ORDER BY own.work_date, targetEmployee.full_name`, {
      replacements: { employeeId: employee.id, from, to }, type: QueryTypes.SELECT
    });
  }

  async function createSwapRequest(userId, input) {
    return db.transaction(async (transaction) => {
      const employee = await employeeForUser(userId, transaction);
      const assignments = await db.query(`SELECT id, employee_id, shift_id, branch_id, work_date
        FROM hr_shift_assignments WHERE id IN (:ids) ORDER BY id FOR UPDATE`, {
        replacements: { ids: [input.requesterAssignmentId, input.targetAssignmentId] }, type: QueryTypes.SELECT, transaction
      });
      if (assignments.length !== 2) throw new AppError(404, 'HR_SHIFT_ASSIGNMENT_NOT_FOUND', 'Jadwal shift tidak ditemukan');
      const own = assignments.find((assignment) => assignment.id === input.requesterAssignmentId);
      const target = assignments.find((assignment) => assignment.id === input.targetAssignmentId);
      if (own.employee_id !== employee.id) throw new AppError(403, 'HR_SHIFT_SWAP_NOT_OWNED', 'Permintaan harus berasal dari jadwal Anda');
      if (own.employee_id === target.employee_id || own.branch_id !== target.branch_id || own.work_date !== target.work_date || own.work_date < new Date().toISOString().slice(0, 10)) {
        throw new AppError(400, 'HR_SHIFT_SWAP_INVALID', 'Jadwal yang ditukar harus milik karyawan berbeda pada cabang dan tanggal yang sama');
      }
      const checkIns = await db.query(`SELECT id FROM hr_attendance_records
        WHERE shift_assignment_id IN (:ids) AND check_in_at IS NOT NULL LIMIT 1`, {
        replacements: { ids: [own.id, target.id] }, type: QueryTypes.SELECT, transaction
      });
      if (checkIns.length) throw new AppError(409, 'HR_SHIFT_SWAP_ALREADY_STARTED', 'Jadwal yang sudah dimulai tidak dapat ditukar');
      const [row] = await db.query(`INSERT INTO hr_shift_swap_requests
        (id, requester_employee_id, requester_assignment_id, target_assignment_id, reason)
        VALUES (:id, :employeeId, :requesterAssignmentId, :targetAssignmentId, :reason)
        RETURNING id, status, created_at AS "createdAt"`, {
        replacements: { id: randomUUID(), employeeId: employee.id, ...input }, transaction
      });
      return row;
    });
  }

  async function listSwapRequests(userId = null, isAdmin = false) {
    return db.query(`SELECT q.id, q.status, q.reason, q.decision_note AS "decisionNote",
      q.created_at AS "createdAt", q.decided_at AS "decidedAt",
      requester.id AS "requesterEmployeeId", requester.full_name AS "requesterName",
      other.id AS "targetEmployeeId", other.full_name AS "targetName",
      a.work_date AS "workDate", a.branch_id AS "branchId", b.code AS "branchCode",
      s1.name AS "requesterShift", s2.name AS "targetShift", q.requester_assignment_id AS "requesterAssignmentId",
      q.target_assignment_id AS "targetAssignmentId"
      FROM hr_shift_swap_requests q
      JOIN hr_employees requester ON requester.id = q.requester_employee_id
      JOIN hr_shift_assignments a ON a.id = q.requester_assignment_id
      JOIN hr_shift_assignments z ON z.id = q.target_assignment_id
      JOIN hr_employees other ON other.id = z.employee_id
      JOIN store_branches b ON b.id = a.branch_id
      JOIN hr_shift_templates s1 ON s1.id = a.shift_id
      JOIN hr_shift_templates s2 ON s2.id = z.shift_id
      WHERE (:isAdmin = true OR EXISTS (
        SELECT 1 FROM hr_employee_assignments ea JOIN hr_employees manager ON manager.id = ea.manager_employee_id
        WHERE ea.employee_id = requester.id AND manager.user_id = :userId
          AND ea.effective_from <= a.work_date AND (ea.effective_to IS NULL OR ea.effective_to >= a.work_date)
      ))
      ORDER BY q.created_at DESC LIMIT 200`, {
      replacements: { userId, isAdmin }, type: QueryTypes.SELECT
    });
  }

  async function decideSwapRequest(id, managerId, managerRole, { decision, decisionNote }) {
    return db.transaction(async (transaction) => {
      const [request] = await db.query(`SELECT * FROM hr_shift_swap_requests WHERE id = :id FOR UPDATE`, {
        replacements: { id }, type: QueryTypes.SELECT, transaction
      });
      if (!request || request.status !== 'pending') throw new AppError(409, 'HR_SHIFT_SWAP_NOT_PENDING', 'Permintaan tukar shift tidak ditemukan atau sudah diputuskan');
      const [requester] = await db.query(`SELECT user_id FROM hr_employees WHERE id = :employeeId`, {
        replacements: { employeeId: request.requester_employee_id }, type: QueryTypes.SELECT, transaction
      });
      const [targetEmployee] = await db.query(`SELECT e.user_id FROM hr_shift_assignments a
        JOIN hr_employees e ON e.id = a.employee_id WHERE a.id = :assignmentId`, {
        replacements: { assignmentId: request.target_assignment_id }, type: QueryTypes.SELECT, transaction
      });
      if (requester?.user_id === managerId || targetEmployee?.user_id === managerId) {
        throw new AppError(403, 'HR_SELF_APPROVAL', 'Karyawan yang terlibat tidak dapat menyetujui permintaannya sendiri');
      }
      if (managerRole !== 'admin') {
        const [manager] = await db.query(`SELECT id FROM hr_employees WHERE user_id = :managerId AND status = 'active'`, {
          replacements: { managerId }, type: QueryTypes.SELECT, transaction
        });
        const [authorized] = manager ? await db.query(`SELECT ea.id FROM hr_employee_assignments ea
          JOIN hr_shift_assignments sa ON sa.id = :requesterAssignmentId
          WHERE ea.manager_employee_id = :managerEmployeeId
            AND ea.employee_id = :employeeId AND ea.effective_from <= sa.work_date
            AND (ea.effective_to IS NULL OR ea.effective_to >= sa.work_date) LIMIT 1`, {
          replacements: { managerEmployeeId: manager.id, requesterAssignmentId: request.requester_assignment_id, employeeId: request.requester_employee_id }, type: QueryTypes.SELECT, transaction
        }) : [];
        if (!authorized) throw new AppError(403, 'HR_SHIFT_SWAP_MANAGER_REQUIRED', 'Persetujuan hanya dapat diberikan oleh atasan langsung atau admin HR');
      }
      if (decision === 'approved') {
        const assignments = await db.query(`SELECT id, employee_id, shift_id, branch_id, work_date
          FROM hr_shift_assignments WHERE id IN (:ids) ORDER BY id FOR UPDATE`, {
          replacements: { ids: [request.requester_assignment_id, request.target_assignment_id] }, type: QueryTypes.SELECT, transaction
        });
        const requesterAssignment = assignments.find((assignment) => assignment.id === request.requester_assignment_id);
        const targetAssignment = assignments.find((assignment) => assignment.id === request.target_assignment_id);
        if (assignments.length !== 2 || !requesterAssignment || !targetAssignment ||
            requesterAssignment.employee_id !== request.requester_employee_id ||
            requesterAssignment.branch_id !== targetAssignment.branch_id ||
            requesterAssignment.work_date !== targetAssignment.work_date ||
            requesterAssignment.work_date < new Date().toISOString().slice(0, 10)) {
          throw new AppError(409, 'HR_SHIFT_SWAP_STALE', 'Jadwal berubah; permintaan tukar shift tidak dapat diterapkan');
        }
        const checkIns = await db.query(`SELECT id FROM hr_attendance_records
          WHERE shift_assignment_id IN (:ids) AND check_in_at IS NOT NULL LIMIT 1`, {
          replacements: { ids: [request.requester_assignment_id, request.target_assignment_id] }, type: QueryTypes.SELECT, transaction
        });
        if (checkIns.length) throw new AppError(409, 'HR_SHIFT_SWAP_ALREADY_STARTED', 'Jadwal yang sudah dimulai tidak dapat ditukar');
        const firstAssignment = assignments.find((assignment) => assignment.id === request.requester_assignment_id);
        const secondAssignment = assignments.find((assignment) => assignment.id === request.target_assignment_id);
        await db.query(`UPDATE hr_shift_assignments SET shift_id = CASE id
          WHEN :firstId THEN :secondShift WHEN :secondId THEN :firstShift END, updated_at = now()
          WHERE id IN (:ids)`, {
          replacements: { firstId: request.requester_assignment_id, secondId: request.target_assignment_id,
            firstShift: firstAssignment.shift_id, secondShift: secondAssignment.shift_id,
            ids: [request.requester_assignment_id, request.target_assignment_id] }, transaction
        });
      }
      const [updated] = await db.query(`UPDATE hr_shift_swap_requests SET status = :status,
        decided_by = :managerId, decision_note = :decisionNote, decided_at = now(), updated_at = now()
        WHERE id = :id RETURNING id, status, decision_note AS "decisionNote", decided_at AS "decidedAt"`, {
        replacements: { id, status: decision, managerId, decisionNote: decisionNote ?? null }, type: QueryTypes.SELECT, transaction
      });
      return updated;
    });
  }

  async function setOvertimeBudget(input, userId) {
    const [row] = await db.query(`INSERT INTO hr_overtime_budgets
      (id, branch_id, budget_month, hours_budget, amount_budget, updated_by)
      VALUES (:id, :branchId, :month, :hoursBudget, :amountBudget, :userId)
      ON CONFLICT (branch_id, budget_month) DO UPDATE SET hours_budget = EXCLUDED.hours_budget,
        amount_budget = EXCLUDED.amount_budget, updated_by = EXCLUDED.updated_by, updated_at = now()
      RETURNING id, branch_id AS "branchId", budget_month AS "month", hours_budget AS "hoursBudget",
        amount_budget AS "amountBudget", updated_at AS "updatedAt"`, {
      replacements: { id: randomUUID(), ...input, userId }, type: QueryTypes.SELECT
    });
    return row;
  }

  async function overtimeBudgetReport({ month, branchId }) {
    return db.query(`WITH actual AS (
        SELECT a.branch_id,
          COALESCE(SUM(o.hours), 0) AS hours_used,
          COALESCE(SUM((e.monthly_base_salary / 173.0) * o.hours * o.multiplier), 0) AS amount_used
        FROM hr_overtime_requests o JOIN hr_employees e ON e.id = o.employee_id
        LEFT JOIN hr_shift_assignments a ON a.employee_id = o.employee_id AND a.work_date = o.work_date
        WHERE o.status = 'approved' AND o.work_date >= CAST(:month AS date)
          AND o.work_date < (CAST(:month AS date) + interval '1 month')
          AND (CAST(:branchId AS uuid) IS NULL OR a.branch_id = :branchId)
        GROUP BY a.branch_id
      )
      SELECT b.id AS "branchId", b.code AS "branchCode", b.name AS "branchName",
        COALESCE(x.hours_used, 0) AS "hoursUsed", COALESCE(x.amount_used, 0) AS "amountUsed",
        COALESCE(budget.hours_budget, 0) AS "hoursBudget", COALESCE(budget.amount_budget, 0) AS "amountBudget",
        CASE WHEN COALESCE(budget.hours_budget, 0) = 0 AND COALESCE(budget.amount_budget, 0) = 0 THEN 'not_configured'
          WHEN COALESCE(x.hours_used, 0) > budget.hours_budget OR COALESCE(x.amount_used, 0) > budget.amount_budget THEN 'over_budget'
          WHEN COALESCE(x.hours_used, 0) >= budget.hours_budget * .8 OR COALESCE(x.amount_used, 0) >= budget.amount_budget * .8 THEN 'warning'
          ELSE 'within_budget' END AS status
      FROM store_branches b LEFT JOIN actual x ON x.branch_id = b.id
      LEFT JOIN hr_overtime_budgets budget ON budget.branch_id = b.id AND budget.budget_month = :month
      WHERE (CAST(:branchId AS uuid) IS NULL OR b.id = :branchId) ORDER BY b.code`, {
      replacements: { month, branchId: branchId || null }, type: QueryTypes.SELECT
    });
  }

  return { listSchedule, setRequirement, listRequirements, coverageReport, createShiftAssignment, generateRecurringRoster,
    listMySchedule, listSwapOptions,
    createSwapRequest, listSwapRequests, decideSwapRequest, setOvertimeBudget, overtimeBudgetReport };
}

export const hrWorkforcePlanningService = createHrWorkforcePlanningService();
