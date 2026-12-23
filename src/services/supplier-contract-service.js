import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { SupplierContractDataRepository } from '../repositories/supplier-contract-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new SupplierContractDataRepository();

const contractIncludes = (models) => dataRepository.contractIncludesCondition(models);

const plain = (value) => value?.get ? value.get({ plain: true }) : value;

export function createSupplierContractService({
  db,
  models = SupplierContractDataRepository.modelsDefaults,
  idGenerator = randomUUID,
  today = () => new Date().toISOString().slice(0, 10)
} = {}) {
  async function loadContract(id, transaction) {
    return dataRepository.loadContractSupplierContractFindByPk(models, id, contractIncludes, transaction);
  }

  return {
    async list({ page = 1, limit = 20, status = 'all', vendorId } = {}) {
      const where = {
        ...(status === 'all' ? {} : { status }),
        ...(vendorId ? { vendorId } : {})
      };
      const result = await dataRepository.listSupplierContractFindAndCountAll(models, where, contractIncludes, limit, page);
      const todayDate = today();
      const reminderDate = new Date(`${todayDate}T00:00:00.000Z`);
      reminderDate.setUTCDate(reminderDate.getUTCDate() + 30);
      const reminderThrough = reminderDate.toISOString().slice(0, 10);
      return {
        data: result.rows.map((row) => {
          const contract = plain(row);
          return {
            ...contract,
            renewalDue: contract.status === 'active' &&
              contract.endDate >= todayDate && contract.endDate <= reminderThrough
          };
        }),
        pagination: { page, limit, total: result.count }
      };
    },

    async create(input, actorId) {
      return new TransactionManager(db).run(async (transaction) => {
        const vendor = await dataRepository.createVendorFindByPk(models, input, transaction);
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Supplier tidak ditemukan atau nonaktif');

        const itemKeys = input.items.map((item) => `${item.itemType}:${item.itemId}`);
        if (new Set(itemKeys).size !== itemKeys.length) {
          throw new AppError(400, 'DUPLICATE_CONTRACT_ITEM', 'Barang hanya boleh tercantum satu kali dalam kontrak');
        }
        for (const itemType of ['product', 'raw-material']) {
          const itemIds = input.items.filter((item) => item.itemType === itemType).map((item) => item.itemId);
          if (!itemIds.length) continue;
          const Model = itemType === 'product' ? models.Product : models.RawMaterial;
          const items = await dataRepository.createModelFindAll(Model, itemIds, transaction);
          if (items.length !== itemIds.length) {
            throw new AppError(400, 'INVALID_CONTRACT_ITEM', 'Satu atau lebih barang kontrak tidak ditemukan atau nonaktif');
          }
        }

        const contract = await dataRepository.createSupplierContractCreate(models, idGenerator, vendor, input, actorId, transaction);
        await dataRepository.createSupplierContractLineBulkCreate(models, input, idGenerator, contract, transaction);
        return plain(await loadContract(contract.id, transaction));
      });
    },

    async setStatus(id, status) {
      return new TransactionManager(db).run(async (transaction) => {
        const contract = await dataRepository.setStatusSupplierContractFindByPk(models, id, transaction);
        if (!contract) throw new AppError(404, 'SUPPLIER_CONTRACT_NOT_FOUND', 'Kontrak supplier tidak ditemukan');

        if (status === 'active') {
          if (contract.status !== 'draft') {
            throw new AppError(409, 'SUPPLIER_CONTRACT_INVALID_STATE', 'Hanya kontrak draft yang dapat diaktifkan');
          }
          if (contract.endDate < today()) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_EXPIRED', 'Kontrak yang sudah berakhir tidak dapat diaktifkan');
          }
          const hasItems = await dataRepository.setStatusSupplierContractLineCount(models, id, transaction);
          if (!hasItems) throw new AppError(409, 'SUPPLIER_CONTRACT_EMPTY', 'Kontrak harus memiliki minimal satu harga barang');
          const vendor = await dataRepository.setStatusVendorFindByPk2(models, contract, transaction);
          if (!vendor?.active) throw new AppError(409, 'INVALID_VENDOR', 'Supplier tidak aktif; kontrak tidak dapat diaktifkan');
          const overlapping = await dataRepository.setStatusSupplierContractFindOne(models, contract, id, transaction);
          if (overlapping) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_PERIOD_OVERLAP', 'Supplier sudah memiliki kontrak aktif pada periode yang beririsan');
          }
        } else if (status === 'cancelled') {
          if (!['draft', 'active'].includes(contract.status)) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_INVALID_STATE', 'Kontrak tidak dapat dibatalkan dari status saat ini');
          }
        } else {
          throw new AppError(400, 'INVALID_SUPPLIER_CONTRACT_STATUS', 'Status kontrak tidak valid');
        }

        await records.update(contract, { status }, { transaction });
        return plain(await loadContract(id, transaction));
      });
    }
  };
}

export const supplierContractService = createSupplierContractService();
