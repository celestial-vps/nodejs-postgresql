import { RawMaterialRepository } from '../repositories/raw-material-repository.js';
import { rawMaterialCreateMapper, rawMaterialUpdateMapper } from '../mappers/raw-material-mapper.js';
import { AppError } from '../utils/errors.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const repository = new RawMaterialRepository();

export function createRawMaterialService({
  rawMaterialRepository = repository,
  db,
  inventory = defaultInventoryService
} = {}) {
  const transactionManager = new TransactionManager(db);
  return {
    list(query) {
      return rawMaterialRepository.findPage(query);
    },

    async create(input, actorId = null) {
      const values = rawMaterialCreateMapper(input);
      const initialStock = Number(values.stock ?? 0);
      if (initialStock <= 0) return rawMaterialRepository.create(values);
      return transactionManager.run(async (transaction) => {
        const material = await rawMaterialRepository.create({ ...values, stock: 0 }, transaction);
        await inventory.receive({
          notes: 'Initial raw-material stock',
          lines: [{
            itemType: 'raw-material', itemId: material.id, quantity: initialStock,
            unitCost: values.unitCost
          }]
        }, actorId, transaction);
        return rawMaterialRepository.findById(material.id, transaction);
      });
    },

    async update(id, input, actorId = null) {
      const values = rawMaterialUpdateMapper(input);
      if (Object.hasOwn(values, 'unitCost')) {
        const current = await rawMaterialRepository.findById(id);
        if (!current) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Raw material record not found');
        const previousCost = Number(current.unitCost);
        const proposedCost = Number(values.unitCost);
        const changePercent = previousCost === 0
          ? (proposedCost === 0 ? 0 : Infinity)
          : Math.abs((proposedCost - previousCost) / previousCost) * 100;
        if (changePercent >= 10) {
          throw new AppError(409, 'COST_APPROVAL_REQUIRED', 'Perubahan harga modal 10% atau lebih harus diajukan untuk persetujuan');
        }
      }
      const requestedStock = values.stock;
      delete values.stock;
      let material;
      if (requestedStock === undefined) {
        material = await rawMaterialRepository.update(id, values);
      } else {
        material = await transactionManager.run(async (transaction) => {
          const current = await rawMaterialRepository.findById(id, transaction);
          if (!current) return null;
          const adjustment = Number(requestedStock) - Number(current.stock);
          if (adjustment !== 0) {
            await inventory.adjustAtDefault({
              itemType: 'raw-material',
              itemId: id,
              adjustment,
              reason: 'Raw material stock adjustment',
              unitCost: values.unitCost ?? current.unitCost
            }, actorId, transaction);
          }
          return Object.keys(values).length
            ? rawMaterialRepository.update(id, values, transaction)
            : rawMaterialRepository.findById(id, transaction);
        });
      }
      if (!material) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Raw material record not found');
      return material;
    },

    async deactivate(id) {
      const material = await rawMaterialRepository.deactivate(id);
      if (!material) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Raw material record not found');
      return material;
    }
  };
}

export const rawMaterialService = createRawMaterialService();
