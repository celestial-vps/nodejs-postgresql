import { EquipmentRepository } from '../repositories/equipment-repository.js';
import { equipmentCreateMapper, equipmentUpdateMapper } from '../mappers/equipment-mapper.js';
import { AppError } from '../utils/errors.js';

const repository = new EquipmentRepository();

export function createEquipmentService({ equipmentRepository = repository } = {}) {
  return {
    list(query) {
      return equipmentRepository.findPage(query);
    },

    create(input) {
      return equipmentRepository.create(equipmentCreateMapper(input));
    },

    async update(id, input) {
      const equipment = await equipmentRepository.update(id, equipmentUpdateMapper(input));
      if (!equipment) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      return equipment;
    },

    async deactivate(id) {
      const equipment = await equipmentRepository.deactivate(id);
      if (!equipment) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Equipment record not found');
      return equipment;
    }
  };
}

export const equipmentService = createEquipmentService();
