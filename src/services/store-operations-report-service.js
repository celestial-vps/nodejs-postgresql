import { StoreOperationsReportRepository } from '../repositories/store-operations-report-repository.js';
const DAY_MS = 86400000;
const NO_BRANCH = 'Tanpa cabang';
/** null when the user may see every branch (an admin without branch assignments). */
const visibleBranches = (user, branchIds) => (user.role === 'admin' && !branchIds.length ? null : branchIds);
const isoDate = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const maintenanceDto = (row) => ({
  id: row.id,
  equipmentId: row.equipmentId,
  equipmentName: row.equipment.name,
  category: row.equipment.category,
  serialNumber: row.equipment.serialNumber,
  warehouseId: row.warehouseId,
  warehouseName: row.warehouse.name,
  branchName: row.warehouse.branch?.name ?? null,
  maintenanceType: row.maintenanceType,
  serviceDate: row.serviceDate,
  dueDate: row.nextServiceDate,
  daysOverdue: daysBetween(row.nextServiceDate, isoDate(row.today)),
  serviceProvider: row.serviceProvider,
  cost: row.cost,
  notes: row.notes
});
export function createStoreOperationsReportService(repository = new StoreOperationsReportRepository()) {
  return {
    /** Positive daysOverdue means the service date has passed. */
    async maintenanceBacklog({ from, to }, user, branchIds = []) {
      const rows = (await repository.listMaintenanceDue({
        from: from ? isoDate(from) : null, to: isoDate(to), branchIds: visibleBranches(user, branchIds)
      })).map(maintenanceDto);
      const summary = rows.reduce((out, row) => {
        out.total += 1;
        if (row.daysOverdue > 0) out.overdue += 1; else out.upcoming += 1;
        out.estimatedCost += Number(row.cost || 0);
        return out;
      }, { total: 0, overdue: 0, upcoming: 0, estimatedCost: 0 });
      return { summary, rows };
    },
    /** Newest month first, then category and branch name. */
    async wasteSummary({ from, to }, user, branchIds = []) {
      const groups = await repository.summarizeWaste({ from: isoDate(from), to: isoDate(to), branchIds: visibleBranches(user, branchIds) });
      const rows = groups
        .map((row) => ({
          month: row.month,
          category: row.category,
          branchName: row.branchName ?? NO_BRANCH,
          entryCount: Number(row.entryCount),
          quantity: row.quantity ?? '0',
          estimatedCost: row.estimatedCost ?? '0'
        }))
        .sort((a, b) => compareText(b.month, a.month) || compareText(a.category, b.category) || compareText(a.branchName, b.branchName));
      const summary = rows.reduce((result, row) => ({
        entryCount: result.entryCount + row.entryCount,
        quantity: result.quantity + Number(row.quantity),
        estimatedCost: result.estimatedCost + Number(row.estimatedCost)
      }), { entryCount: 0, quantity: 0, estimatedCost: 0 });
      return { from, to, summary, rows };
    }
  };
}
export const storeOperationsReportService = createStoreOperationsReportService();
