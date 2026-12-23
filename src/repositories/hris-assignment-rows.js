import { Op, literal } from 'sequelize';
import { HREmployeeAssignment } from '../config/models.js';

/** Where fragment for assignments in effect today (database date): effective_from <= today <= effective_to (open-ended). */
export function inEffectToday() {
  return {
    effectiveFrom: { [Op.lte]: literal('CURRENT_DATE') },
    [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: literal('CURRENT_DATE') } }]
  };
}

/** Every assignment in effect today, optionally only for the given employees. */
export function currentAssignments({ employeeIds = null, transaction = undefined } = {}) {
  const where = inEffectToday();
  if (employeeIds) where.employeeId = { [Op.in]: employeeIds };
  return HREmployeeAssignment.findAll({
    attributes: ['id', 'employeeId', 'orgUnitId', 'positionId', 'managerEmployeeId', 'matrixManagerEmployeeId', 'effectiveFrom', 'createdAt'],
    where, raw: true, transaction
  });
}

const isLater = (a, b) => String(a.effectiveFrom) > String(b.effectiveFrom)
  || (String(a.effectiveFrom) === String(b.effectiveFrom) && new Date(a.createdAt ?? 0) > new Date(b.createdAt ?? 0));

/**
 * employeeId -> the assignment in effect today with the latest effective_from, then the latest created (like
 * `ORDER BY effective_from DESC, created_at DESC LIMIT 1`).
 */
export function latestAssignmentByEmployee(assignments) {
  const latest = new Map();
  for (const assignment of assignments) {
    const current = latest.get(assignment.employeeId);
    if (!current || isLater(assignment, current)) latest.set(assignment.employeeId, assignment);
  }
  return latest;
}

/**
 * `round(numerator / denominator, scale)` as a numeric string, rounding half away from zero like PostgreSQL numeric.
 * Both arguments are non-negative integers; `multiplier` scales the ratio first (100 for a percentage).
 */
export function roundRatio(numerator, denominator, scale, multiplier = 1) {
  const factor = 10n ** BigInt(scale);
  const top = BigInt(numerator) * BigInt(multiplier) * factor;
  const bottom = BigInt(denominator);
  const rounded = (2n * top + bottom) / (2n * bottom);
  const digits = rounded.toString().padStart(scale + 1, '0');
  return scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
}
