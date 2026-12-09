import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Product,
  RawMaterial,
  SupplierContract,
  SupplierContractLine,
  Vendor
} from '../config/models.js';
import { AppError } from '../utils/errors.js';

const contractIncludes = (models) => [
  { model: models.Vendor, as: 'vendor', attributes: ['id', 'name'] },
  {
    model: models.SupplierContractLine,
    as: 'items',
    include: [
      { model: models.Product, as: 'product', attributes: ['id', 'sku', 'name', 'unit'], required: false },
      { model: models.RawMaterial, as: 'rawMaterial', attributes: ['id', 'sku', 'name', 'unit'], required: false }
    ]
  }
];

const plain = (value) => value?.get ? value.get({ plain: true }) : value;

export function createSupplierContractService({
  db = sequelize,
  models = { Product, RawMaterial, SupplierContract, SupplierContractLine, Vendor },
  idGenerator = randomUUID,
  today = () => new Date().toISOString().slice(0, 10)
} = {}) {
  async function loadContract(id, transaction) {
    return models.SupplierContract.findByPk(id, {
      include: contractIncludes(models),
      transaction
    });
  }

  return {
    async list({ page = 1, limit = 20, status = 'all', vendorId } = {}) {
      const where = {
        ...(status === 'all' ? {} : { status }),
        ...(vendorId ? { vendorId } : {})
      };
      const result = await models.SupplierContract.findAndCountAll({
        where,
        include: contractIncludes(models),
        order: [['endDate', 'ASC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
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
      return db.transaction(async (transaction) => {
        const vendor = await models.Vendor.findByPk(input.vendorId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!vendor?.active) throw new AppError(400, 'INVALID_VENDOR', 'Supplier tidak ditemukan atau nonaktif');

        const itemKeys = input.items.map((item) => `${item.itemType}:${item.itemId}`);
        if (new Set(itemKeys).size !== itemKeys.length) {
          throw new AppError(400, 'DUPLICATE_CONTRACT_ITEM', 'Barang hanya boleh tercantum satu kali dalam kontrak');
        }
        for (const itemType of ['product', 'raw-material']) {
          const itemIds = input.items.filter((item) => item.itemType === itemType).map((item) => item.itemId);
          if (!itemIds.length) continue;
          const Model = itemType === 'product' ? models.Product : models.RawMaterial;
          const items = await Model.findAll({
            where: { id: { [Op.in]: itemIds }, active: true },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (items.length !== itemIds.length) {
            throw new AppError(400, 'INVALID_CONTRACT_ITEM', 'Satu atau lebih barang kontrak tidak ditemukan atau nonaktif');
          }
        }

        const contract = await models.SupplierContract.create({
          id: idGenerator(),
          vendorId: vendor.id,
          contractNumber: input.contractNumber.trim(),
          title: input.title.trim(),
          startDate: input.startDate,
          endDate: input.endDate,
          paymentTermDays: input.paymentTermDays ?? 0,
          notes: input.notes?.trim() || null,
          status: 'draft',
          createdBy: actorId
        }, { transaction });
        await models.SupplierContractLine.bulkCreate(input.items.map((item) => ({
          id: idGenerator(),
          contractId: contract.id,
          itemType: item.itemType,
          productId: item.itemType === 'product' ? item.itemId : null,
          rawMaterialId: item.itemType === 'raw-material' ? item.itemId : null,
          unitCost: Number(item.unitCost).toFixed(2)
        })), { transaction });
        return plain(await loadContract(contract.id, transaction));
      });
    },

    async setStatus(id, status) {
      return db.transaction(async (transaction) => {
        const contract = await models.SupplierContract.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
        if (!contract) throw new AppError(404, 'SUPPLIER_CONTRACT_NOT_FOUND', 'Kontrak supplier tidak ditemukan');

        if (status === 'active') {
          if (contract.status !== 'draft') {
            throw new AppError(409, 'SUPPLIER_CONTRACT_INVALID_STATE', 'Hanya kontrak draft yang dapat diaktifkan');
          }
          if (contract.endDate < today()) {
            throw new AppError(409, 'SUPPLIER_CONTRACT_EXPIRED', 'Kontrak yang sudah berakhir tidak dapat diaktifkan');
          }
          const hasItems = await models.SupplierContractLine.count({
            where: { contractId: id },
            transaction
          });
          if (!hasItems) throw new AppError(409, 'SUPPLIER_CONTRACT_EMPTY', 'Kontrak harus memiliki minimal satu harga barang');
          const vendor = await models.Vendor.findByPk(contract.vendorId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
          if (!vendor?.active) throw new AppError(409, 'INVALID_VENDOR', 'Supplier tidak aktif; kontrak tidak dapat diaktifkan');
          const overlapping = await models.SupplierContract.findOne({
            where: {
              vendorId: contract.vendorId,
              status: 'active',
              startDate: { [Op.lte]: contract.endDate },
              endDate: { [Op.gte]: contract.startDate },
              id: { [Op.ne]: id }
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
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

        await contract.update({ status }, { transaction });
        return plain(await loadContract(id, transaction));
      });
    }
  };
}

export const supplierContractService = createSupplierContractService();
