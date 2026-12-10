import { BranchRepository } from '../repositories/branch-repository.js';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { InventoryWarehouse, StoreBranch } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const branches = new BranchRepository();

export function listBranches(branchIds = null) {
  return branches.findAll(branchIds);
}

export function listAccessibleBranches(branchIds) {
  return branches.findAll(branchIds);
}

export async function getBranchDashboard({ branchId, from, to } = {}, branchIds = null) {
  if (Array.isArray(branchIds) && branchIds.length === 0) {
    throw new AppError(403, 'BRANCH_ASSIGNMENT_REQUIRED', 'Manajer harus ditugaskan ke setidaknya satu cabang');
  }
  if (branchId && Array.isArray(branchIds) && !branchIds.some((id) =>
    String(id).toLowerCase() === String(branchId).toLowerCase())) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }

  const assignedBranchIds = branchId ? [branchId] : branchIds;
  const branchWhere = assignedBranchIds ? { id: assignedBranchIds, active: true } : { active: true };
  const branchRows = await StoreBranch.findAll({
    where: branchWhere,
    attributes: ['id', 'code', 'name'],
    order: [['name', 'ASC']]
  });
  const accessibleIds = branchRows.map((branch) => branch.id);
  if (!accessibleIds.length) {
    if (branchId) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Cabang tidak ditemukan atau tidak aktif');
    return { from, to, branches: [], totals: emptyBranchDashboardTotals() };
  }

  const periodTo = to ?? new Date().toISOString().slice(0, 10);
  const periodFrom = from ?? `${periodTo.slice(0, 7)}-01`;
  const replacements = { branchIds: accessibleIds, from: periodFrom, to: periodTo };
  const [salesRows, purchaseRows, stockRows, expenseRows, approvalRows] = await Promise.all([
    sequelize.query(
      `SELECT w.branch_id AS "branchId",
              count(*) FILTER (WHERE s.status = 'done')::integer AS "saleCount",
              COALESCE(sum(s.total) FILTER (WHERE s.status = 'done'), 0)::numeric(18,2)::text AS "salesTotal",
              count(*) FILTER (WHERE s.status = 'voided')::integer AS "voidedCount",
              count(*) FILTER (WHERE s.status IN ('done', 'voided') AND s.finished_at IS NOT NULL)::integer
                AS "timedTransactionCount",
              avg(EXTRACT(EPOCH FROM (s.finished_at - s.created_at)) / 60)
                FILTER (WHERE s.status IN ('done', 'voided') AND s.finished_at IS NOT NULL)::numeric(12,2)::text
                AS "averageTransactionMinutes"
       FROM sales s JOIN inventory_warehouses w ON w.id = s.warehouse_id
       WHERE s.created_at >= CAST(:from AS date)
         AND s.created_at < CAST(:to AS date) + INTERVAL '1 day'
         AND w.branch_id IN (:branchIds)
       GROUP BY w.branch_id`,
      { replacements, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT w.branch_id AS "branchId", count(*)::integer AS "openPurchaseOrders"
       FROM purchase_orders po JOIN inventory_warehouses w ON w.id = po.warehouse_id
       WHERE po.status IN ('draft', 'ordered', 'partially_received')
         AND po.order_date BETWEEN :from AND :to AND w.branch_id IN (:branchIds)
       GROUP BY w.branch_id`,
      { replacements, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT w.branch_id AS "branchId", count(*)::integer AS "stockLines",
              COALESCE(sum(b.on_hand - b.reserved), 0)::numeric(18,3)::text AS "availableUnits",
              COALESCE(sum((b.on_hand - b.reserved) * b.average_cost), 0)::numeric(18,2)::text AS "inventoryValue"
       FROM inventory_balances b
       JOIN inventory_locations l ON l.id = b.location_id
       JOIN inventory_warehouses w ON w.id = l.warehouse_id
       WHERE w.branch_id IN (:branchIds)
       GROUP BY w.branch_id`,
      { replacements, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT branch_id AS "branchId", COALESCE(sum(amount), 0)::numeric(18,2)::text AS "operatingExpenses"
       FROM branch_operating_expenses
       WHERE expense_date BETWEEN :from AND :to AND branch_id IN (:branchIds)
       GROUP BY branch_id`,
      { replacements, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT branch_id AS "branchId", count(*)::integer AS "pendingApprovals"
       FROM inventory_approvals WHERE status = 'pending' AND branch_id IN (:branchIds)
       GROUP BY branch_id`,
      { replacements, type: QueryTypes.SELECT }
    )
  ]);

  const indexByBranch = (rows) => new Map(rows.map((row) => [row.branchId, row]));
  const salesByBranch = indexByBranch(salesRows);
  const purchaseByBranch = indexByBranch(purchaseRows);
  const stockByBranch = indexByBranch(stockRows);
  const expensesByBranch = indexByBranch(expenseRows);
  const approvalsByBranch = indexByBranch(approvalRows);
  const data = branchRows.map((branch) => ({
    id: branch.id,
    code: branch.code,
    name: branch.name,
    saleCount: salesByBranch.get(branch.id)?.saleCount ?? 0,
    salesTotal: salesByBranch.get(branch.id)?.salesTotal ?? '0.00',
    voidedCount: salesByBranch.get(branch.id)?.voidedCount ?? 0,
    timedTransactionCount: salesByBranch.get(branch.id)?.timedTransactionCount ?? 0,
    averageTransactionMinutes: salesByBranch.get(branch.id)?.averageTransactionMinutes ?? null,
    openPurchaseOrders: purchaseByBranch.get(branch.id)?.openPurchaseOrders ?? 0,
    stockLines: stockByBranch.get(branch.id)?.stockLines ?? 0,
    availableUnits: stockByBranch.get(branch.id)?.availableUnits ?? '0.000',
    inventoryValue: stockByBranch.get(branch.id)?.inventoryValue ?? '0.00',
    operatingExpenses: expensesByBranch.get(branch.id)?.operatingExpenses ?? '0.00',
    pendingApprovals: approvalsByBranch.get(branch.id)?.pendingApprovals ?? 0
  }));

  const totals = data.reduce((sum, branch) => ({
    saleCount: sum.saleCount + branch.saleCount,
    salesTotal: sum.salesTotal + Number(branch.salesTotal),
    openPurchaseOrders: sum.openPurchaseOrders + branch.openPurchaseOrders,
    stockLines: sum.stockLines + branch.stockLines,
    availableUnits: sum.availableUnits + Number(branch.availableUnits),
    inventoryValue: sum.inventoryValue + Number(branch.inventoryValue),
    operatingExpenses: sum.operatingExpenses + Number(branch.operatingExpenses),
    pendingApprovals: sum.pendingApprovals + branch.pendingApprovals,
    voidedCount: sum.voidedCount + branch.voidedCount,
    timedTransactionCount: sum.timedTransactionCount + branch.timedTransactionCount,
    averageTransactionMinutes: sum.timedTransactionCount + branch.timedTransactionCount
      ? (sum.averageTransactionMinutes * sum.timedTransactionCount +
        Number(branch.averageTransactionMinutes ?? 0) * branch.timedTransactionCount) /
        (sum.timedTransactionCount + branch.timedTransactionCount)
      : null
  }), emptyBranchDashboardTotals());

  return { from: periodFrom, to: periodTo, branches: data, totals };
}

function emptyBranchDashboardTotals() {
  return {
    saleCount: 0, salesTotal: 0, voidedCount: 0, timedTransactionCount: 0,
    averageTransactionMinutes: null,
    openPurchaseOrders: 0, stockLines: 0,
    availableUnits: 0, inventoryValue: 0, operatingExpenses: 0, pendingApprovals: 0
  };
}

export async function createBranch(input, branchIds = null) {
  if (Array.isArray(branchIds)) throw new AppError(403, 'BRANCH_ADMIN_SCOPE_REQUIRED', 'Hanya admin tanpa pembatasan cabang yang dapat membuat cabang');
  const code = input.code.toUpperCase();
  if (await branches.findByCode(code)) {
    throw new AppError(409, 'BRANCH_CODE_IN_USE', 'Branch code is already registered');
  }
  return branches.create({ ...input, code });
}

export async function updateBranch(id, input, branchIds = null) {
  const branch = await branches.findById(id);
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  if (Array.isArray(branchIds) && !branchIds.includes(branch.id)) throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  const values = { ...input };
  if (values.code) {
    values.code = values.code.toUpperCase();
    if (values.code !== branch.code && await branches.findByCode(values.code)) {
      throw new AppError(409, 'BRANCH_CODE_IN_USE', 'Branch code is already registered');
    }
  }
  if (values.active === false && await InventoryWarehouse.count({
    where: { branchId: id, isPosDefault: true }
  })) {
    throw new AppError(409, 'DEFAULT_BRANCH_IN_USE', 'Cabang dengan gudang POS default tidak dapat dinonaktifkan');
  }
  await branch.update(values);
  return branch;
}

export async function validateBranchAssignments(branchIds, transaction) {
  if (!branchIds?.length) {
    throw new AppError(400, 'BRANCH_ASSIGNMENT_REQUIRED', 'At least one branch must be assigned');
  }
  const uniqueIds = [...new Set(branchIds)];
  const activeBranches = await branches.findActiveByIds(uniqueIds, { transaction });
  if (activeBranches.length !== uniqueIds.length) {
    throw new AppError(400, 'INVALID_BRANCH_ASSIGNMENT', 'One or more branches are unavailable');
  }
  return activeBranches;
}

export async function defaultBranchAssignment(transaction) {
  const branch = await StoreBranch.findOne({
    where: { code: 'MAIN', active: true },
    attributes: ['id'],
    transaction
  });
  if (!branch) {
    throw new AppError(500, 'DEFAULT_BRANCH_MISSING', 'Default branch is not configured');
  }
  return [branch.id];
}
