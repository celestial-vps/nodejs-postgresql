import { AdminRegisterRepository } from '../repositories/admin-register-repository.js';
import { multiplyDecimal } from '../utils/decimal.js';
/** Scales of the numeric columns in migration 175. */
const QUANTITY_SCALE = 4;
const FACTOR_SCALE = 8;
const KG_SCALE = 8;
const ZERO_KG = (0).toFixed(KG_SCALE);
const activityDto = ({ branch, ...row }) => ({
  id: row.id,
  branchId: row.branchId,
  ...(branch ? { branchName: branch.name } : {}),
  activityDate: row.activityDate,
  category: row.category,
  description: row.description,
  quantity: row.quantity,
  unit: row.unit,
  emissionFactor: row.emissionFactor,
  factorSource: row.factorSource,
  kgCo2e: row.kgCo2e,
  createdAt: row.createdAt
});
export function createSustainabilityEmissionsService(repository = new AdminRegisterRepository()) {
  return {
    async list({ from, to, branchId, category = 'all' }) {
      const filter = { from, to, branchId: branchId || null };
      const [entries, byCategory, total] = await Promise.all([
        repository.listEmissionActivities({ ...filter, category }),
        repository.emissionsByCategory(filter),
        repository.totalEmissions(filter)
      ]);
      return {
        from,
        to,
        totalKgCo2e: total ?? ZERO_KG,
        byCategory: byCategory.map((row) => ({ category: row.category, activityCount: Number(row.activityCount), kgCo2e: row.kgCo2e })),
        entries: entries.map(activityDto)
      };
    },
    /** kg CO2e = quantity × emission factor, computed exactly and rounded to 8 decimals. */
    async create(input, actorId) {
      const row = await repository.createEmissionActivity({
        branchId: input.branchId,
        activityDate: input.activityDate,
        category: input.category,
        description: input.description,
        quantity: input.quantity,
        unit: input.unit,
        emissionFactor: input.emissionFactor,
        factorSource: input.factorSource,
        kgCo2e: multiplyDecimal(input.quantity, QUANTITY_SCALE, input.emissionFactor, FACTOR_SCALE, KG_SCALE),
        createdBy: actorId
      });
      return activityDto(row);
    }
  };
}
export const sustainabilityEmissionsService = createSustainabilityEmissionsService();
