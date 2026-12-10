import { EquipmentRepository } from '../repositories/equipment-repository.js';
import { equipmentCreateMapper, equipmentUpdateMapper } from '../mappers/equipment-mapper.js';
import { AppError } from '../utils/errors.js';

function assertEquipmentBranch(branchId, branchIds) {
  if (Array.isArray(branchIds) && !branchIds.some((id) => String(id).toLowerCase() === String(branchId).toLowerCase())) {
    throw new AppError(403, 'BRANCH_ACCESS_DENIED', 'Akun tidak memiliki akses ke cabang ini');
  }
}

const repository = new EquipmentRepository();

export function createEquipmentService({ equipmentRepository = repository } = {}) {
  return {
    list(query, branchIds = null) {
      return equipmentRepository.findPage(query, branchIds);
    },

    async create(input, branchIds = null) {
      const branchId = input.branchId ?? (Array.isArray(branchIds) && branchIds.length === 1 ? branchIds[0] : undefined);
      if (Array.isArray(branchIds) && !branchId) throw new AppError(400, 'EQUIPMENT_BRANCH_REQUIRED', 'Pilih cabang untuk peralatan');
      if (branchId) assertEquipmentBranch(branchId, branchIds);
      return equipmentRepository.create(equipmentCreateMapper({ ...input, ...(branchId ? { branchId } : {}) }));
    },

    async update(id, input, branchIds = null) {
      const existing = await equipmentRepository.findById(id);
      if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      assertEquipmentBranch(existing.branchId, branchIds);
      if (input.branchId) assertEquipmentBranch(input.branchId, branchIds);
      const equipment = await equipmentRepository.update(id, equipmentUpdateMapper(input));
      if (!equipment) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      return equipment;
    },

    async deactivate(id, branchIds = null) {
      const existing = await equipmentRepository.findById(id);
      if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      assertEquipmentBranch(existing.branchId, branchIds);
      const equipment = await equipmentRepository.deactivate(id);
      if (!equipment) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      return equipment;
    }
  };
}

export const equipmentService = createEquipmentService();
