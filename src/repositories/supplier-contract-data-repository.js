import { Op } from 'sequelize';
import { Product, RawMaterial, SupplierContract, SupplierContractLine, Vendor } from '../config/models.js';
/**
 * Sequelize model code of supplier-contract-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class SupplierContractDataRepository {
  static modelsDefaults = { Product, RawMaterial, SupplierContract, SupplierContractLine, Vendor };
  contractIncludesCondition(models) {
    return [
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
  }
  loadContractSupplierContractFindByPk(models, id, contractIncludes, transaction) {
    return models.SupplierContract.findByPk(id, {
      include: contractIncludes(models),
      transaction
    });
  }
  listSupplierContractFindAndCountAll(models, where, contractIncludes, limit, page) {
    return models.SupplierContract.findAndCountAll({
        where,
        include: contractIncludes(models),
        order: [['endDate', 'ASC'], ['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit,
        distinct: true
      });
  }
  createVendorFindByPk(models, input, transaction) {
    return models.Vendor.findByPk(input.vendorId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createModelFindAll(Model, itemIds, transaction) {
    return Model.findAll({
            where: { id: { [Op.in]: itemIds }, active: true },
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  createSupplierContractCreate(models, idGenerator, vendor, input, actorId, transaction) {
    return models.SupplierContract.create({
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
  }
  createSupplierContractLineBulkCreate(models, input, idGenerator, contract, transaction) {
    return models.SupplierContractLine.bulkCreate(input.items.map((item) => ({
          id: idGenerator(),
          contractId: contract.id,
          itemType: item.itemType,
          productId: item.itemType === 'product' ? item.itemId : null,
          rawMaterialId: item.itemType === 'raw-material' ? item.itemId : null,
          unitCost: Number(item.unitCost).toFixed(2)
        })), { transaction });
  }
  setStatusSupplierContractFindByPk(models, id, transaction) {
    return models.SupplierContract.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  setStatusSupplierContractLineCount(models, id, transaction) {
    return models.SupplierContractLine.count({
            where: { contractId: id },
            transaction
          });
  }
  setStatusVendorFindByPk2(models, contract, transaction) {
    return models.Vendor.findByPk(contract.vendorId, {
            transaction,
            lock: transaction.LOCK.UPDATE
          });
  }
  setStatusSupplierContractFindOne(models, contract, id, transaction) {
    return models.SupplierContract.findOne({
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
  }
}
