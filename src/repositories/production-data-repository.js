import { Product, ProductionMaterialLine, RawMaterial, ProductionEquipmentLine, Equipment, InventoryLocation, ProductionRecipe, User, InventoryLot, ProductionRecipeMaterial, ProductionRun, ProductionStageInspection, ProductionRecipeVersion, ProductVariant, ProductionWorkOrder, InventoryBalance } from '../config/models.js';
import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
/**
 * Sequelize model code of production-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class ProductionDataRepository {
  moduleCondition() {
    return [
  { model: Product, as: 'product', attributes: ['id', 'name', 'sku', 'unit'] },
  { model: ProductionMaterialLine, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku', 'unit'] }] },
  { model: ProductionEquipmentLine, as: 'equipment', include: [{ model: Equipment, as: 'equipmentRecord', attributes: ['id', 'name', 'assetTag'] }] },
  { model: InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
  { model: ProductionRecipe, as: 'recipe', attributes: ['id', 'name', 'yieldTolerancePercent'] },
  { model: User, as: 'operator', attributes: ['id', 'name', 'employeeCode'] },
  { model: InventoryLot, as: 'outputLot', attributes: ['id', 'lotNumber', 'locationId'] }
];
  }
  moduleCondition2() {
    return [
  { model: Product, as: 'product', attributes: ['id', 'name', 'sku', 'unit'] },
  { model: ProductionRecipeMaterial, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku', 'unit', 'active'] }] }
];
  }
  moduleCondition3(recipeIncludes) {
    return [
  { model: ProductionRecipe, as: 'recipe', include: recipeIncludes },
  { model: InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
  { model: User, as: 'operator', attributes: ['id', 'name', 'employeeCode'] },
  { model: ProductionRun, as: 'productionRun', attributes: ['id', 'reference', 'quantity', 'targetQuantity', 'yieldVariancePercent', 'qcStatus'] },
  { model: ProductionStageInspection, as: 'stageInspections', attributes: ['id', 'stageIndex', 'stageName', 'status', 'measurements', 'note', 'inspectedBy', 'inspectedAt'] }
];
  }
  expandRecipeProductionRecipeFindByPk(recipeId, recipeIncludes, transaction) {
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
  }
  saveRecipeVersionProductionRecipeFindByPk(recipe, recipeIncludes, transaction) {
    return ProductionRecipe.findByPk(recipe.id, { include: recipeIncludes, transaction });
  }
  saveRecipeVersionProductionRecipeVersionFindOne(recipe, transaction) {
    return ProductionRecipeVersion.findOne({ where: { recipeId: recipe.id, version: recipe.version }, transaction });
  }
  saveRecipeVersionProductionRecipeVersionCreate(recipe, values, transaction) {
    return ProductionRecipeVersion.create({ id: randomUUID(), recipeId: recipe.id, version: recipe.version, ...values }, { transaction });
  }
  validateRecipeInputProductFindOne(input, transaction) {
    return Product.findOne({ where: { id: input.productId, active: true }, transaction });
  }
  validateRecipeInputProductVariantFindOne(product, transaction) {
    return ProductVariant.findOne({ where: { variantProductId: product.id }, transaction });
  }
  validateRecipeInputRawMaterialFindByPk(line, transaction) {
    return RawMaterial.findByPk(line.rawMaterialId, { transaction });
  }
  validateRecipeInputRawMaterialFindByPk2(substituteId, transaction) {
    return RawMaterial.findByPk(substituteId, { transaction });
  }
  validateRecipeInputProductionRecipeFindOne(componentId, transaction) {
    return ProductionRecipe.findOne({ where: { id: componentId, active: true, approvalStatus: 'approved' }, transaction });
  }
  optionsCondition(recipeIncludes) {
    return [
      ProductVariant.findAll({ include: [{ model: Product, as: 'variantProduct', where: { active: true }, attributes: ['id', 'name', 'sku', 'unit', 'stock'] }], order: [[{ model: Product, as: 'variantProduct' }, 'name', 'ASC']] }),
      RawMaterial.findAll({ where: { active: true }, attributes: ['id', 'name', 'sku', 'unit', 'stock', 'unitCost'], order: [['name', 'ASC']] }),
      Equipment.findAll({ where: { active: true, status: 'active' }, attributes: ['id', 'name', 'assetTag', 'category'], order: [['name', 'ASC']] }),
      InventoryLocation.findAll({ where: { active: true, locationType: 'storage' }, attributes: ['id', 'name', 'code', 'warehouseId'], order: [['name', 'ASC']] }),
      ProductionRecipe.findAll({ include: recipeIncludes, order: [['name', 'ASC']] }),
      User.findAll({ where: { active: true }, attributes: ['id', 'name', 'employeeCode', 'role'], order: [['name', 'ASC']] })
    ];
  }
  listRecipesProductionRecipeFindAll(recipeIncludes) {
    return ProductionRecipe.findAll({ include: [...recipeIncludes, { model: ProductionRecipeVersion, as: 'versions', attributes: ['id', 'version', 'snapshot', 'approvalStatus', 'changedBy', 'reviewedBy', 'reviewNote', 'createdAt', 'reviewedAt'], order: [['version', 'DESC']] }], order: [['active', 'DESC'], ['name', 'ASC']] });
  }
  createRecipeProductionRecipeCreate(id, input, actorId, transaction) {
    return ProductionRecipe.create({
        id, name: input.name.trim(), productId: input.productId,
        outputQuantity: input.outputQuantity, notes: input.notes?.trim() || null, createdBy: actorId,
        version: 1, approvalStatus: 'pending', active: true, yieldTolerancePercent: input.yieldTolerancePercent ?? 0,
        workInstructions: input.workInstructions?.trim() || null, instructionAttachments: input.instructionAttachments ?? [],
        steps: input.steps ?? [], components: input.components ?? []
      }, { transaction });
  }
  createRecipeProductionRecipeMaterialBulkCreate(input, recipe, transaction) {
    return ProductionRecipeMaterial.bulkCreate(input.materials.map((line) => ({
        id: randomUUID(), recipeId: recipe.id, rawMaterialId: line.rawMaterialId, quantity: line.quantity,
        substituteMaterialIds: line.substituteMaterialIds ?? []
      })), { transaction });
  }
  createRecipeProductionRecipeFindByPk(recipe, recipeIncludes, transaction) {
    return ProductionRecipe.findByPk(recipe.id, { include: recipeIncludes, transaction });
  }
  updateRecipeProductionRecipeFindByPk2(recipeId, transaction) {
    return ProductionRecipe.findByPk(recipeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  updateRecipeProductionRecipeMaterialDestroy(recipeId, transaction) {
    return ProductionRecipeMaterial.destroy({ where: { recipeId }, transaction });
  }
  updateRecipeProductionRecipeMaterialBulkCreate2(input, recipeId, transaction) {
    return ProductionRecipeMaterial.bulkCreate(input.materials.map((line) => ({
        id: randomUUID(), recipeId, rawMaterialId: line.rawMaterialId, quantity: line.quantity,
        substituteMaterialIds: line.substituteMaterialIds ?? []
      })), { transaction });
  }
  updateRecipeProductionRecipeFindByPk3(recipeId, recipeIncludes, transaction) {
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
  }
  addRecipeAttachmentProductionRecipeFindByPk(recipeId, recipeIncludes) {
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes });
  }
  decideRecipeApprovalProductionRecipeFindByPk4(recipeId, transaction) {
    return ProductionRecipe.findByPk(recipeId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  decideRecipeApprovalProductionRecipeVersionFindOne(recipeId, recipe, transaction) {
    return ProductionRecipeVersion.findOne({ where: { recipeId, version: recipe.version }, transaction, lock: transaction.LOCK.UPDATE });
  }
  decideRecipeApprovalProductionRecipeFindByPk5(recipeId, recipeIncludes, transaction) {
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
  }
  setRecipeActiveProductionRecipeFindByPk(recipeId) {
    return ProductionRecipe.findByPk(recipeId);
  }
  setRecipeActiveProductionRecipeFindByPk2(recipeId, recipeIncludes) {
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes });
  }
  listProductionRunFindAll(runIncludes) {
    return ProductionRun.findAll({ include: runIncludes, order: [['createdAt', 'DESC']], limit: 100 });
  }
  writeRunProductionRecipeFindOne(input, recipeIncludes, transaction) {
    return ProductionRecipe.findOne({ where: { id: input.recipeId, active: true, approvalStatus: 'approved' }, include: recipeIncludes, transaction, lock: transaction.LOCK.UPDATE });
  }
  writeRunProductVariantFindOne(productId, transaction) {
    return ProductVariant.findOne({ where: { variantProductId: productId }, include: [{ model: Product, as: 'variantProduct', where: { active: true } }], transaction });
  }
  writeRunInventoryLocationFindByPk(input, transaction) {
    return InventoryLocation.findByPk(input.locationId, { transaction });
  }
  writeRunInventoryLocationFindOne(sourceLocation, transaction) {
    return InventoryLocation.findOne({ where: { warehouseId: sourceLocation.warehouseId, locationType: 'quarantine', active: true }, transaction });
  }
  writeRunProductionRunCreate(reference, sourceLocation, recipe, productId, outputQuantity, targetQuantity, variance, input, startedAt, completedAt, actorId, expectedMaterials, actualMaterials, transaction) {
    return ProductionRun.create({
        id: randomUUID(), reference, locationId: sourceLocation.id, recipeId: recipe?.id ?? null,
        recipeVersion: recipe?.version ?? null, recipeName: recipe?.name ?? null, productId, quantity: outputQuantity,
        targetQuantity, yieldVariancePercent: variance, operatorId: input.operatorId ?? null, startedAt, completedAt,
        notes: input.notes?.trim() || null, createdBy: actorId, byproducts: [], waste: input.waste ?? [],
        actualMaterialUses: { expected: expectedMaterials.map(({ rawMaterialId, quantity }) => ({ rawMaterialId, quantity })), actual: actualMaterials }
      }, { transaction });
  }
  writeRunRawMaterialFindByPk(line, transaction) {
    return RawMaterial.findByPk(line.rawMaterialId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  writeRunEquipmentFindByPk(equipmentId, transaction) {
    return Equipment.findByPk(equipmentId, { transaction });
  }
  writeRunProductVariantFindOne2(byproduct, transaction) {
    return ProductVariant.findOne({ where: { variantProductId: byproduct.productId }, include: [{ model: Product, as: 'variantProduct', where: { active: true } }], transaction });
  }
  writeRunProductionMaterialLineBulkCreate(materialLines, transaction) {
    return ProductionMaterialLine.bulkCreate(materialLines, { transaction });
  }
  writeRunProductionEquipmentLineBulkCreate(equipmentIds, run, transaction) {
    return ProductionEquipmentLine.bulkCreate(equipmentIds.map((equipmentId) => ({ id: randomUUID(), productionRunId: run.id, equipmentId })), { transaction });
  }
  listWorkOrdersProductionWorkOrderFindAll(workOrderIncludes) {
    return ProductionWorkOrder.findAll({ include: workOrderIncludes, order: [['scheduledAt', 'ASC'], ['createdAt', 'DESC']], limit: 200 });
  }
  materialRequirementsProductionWorkOrderFindAll() {
    return ProductionWorkOrder.findAll({ where: { status: { [Op.in]: ['scheduled', 'in_progress'] } }, order: [['scheduledAt', 'ASC']] });
  }
  materialRequirementsRawMaterialFindByPk(row) {
    return RawMaterial.findByPk(row.rawMaterialId, { attributes: ['id', 'name', 'sku', 'unit'] });
  }
  materialRequirementsInventoryBalanceFindOne(row) {
    return InventoryBalance.findOne({ where: { itemType: 'raw-material', rawMaterialId: row.rawMaterialId, locationId: row.locationId }, attributes: ['onHand', 'reserved'] });
  }
  traceLotInventoryLotFindAll(lotNumber) {
    return InventoryLot.findAll({ where: { lotNumber }, include: [
      { model: Product, as: 'product', attributes: ['id', 'name', 'sku'] },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }
    ] });
  }
  traceLotProductionMaterialLineFindAll(lotIds) {
    return ProductionMaterialLine.findAll({ where: { sourceLots: { [Op.contains]: lotIds.map((lotId) => [{ lotId }]).flat() } }, include: [
      { model: ProductionRun, as: 'productionRun', include: [{ model: Product, as: 'product', attributes: ['id', 'name', 'sku'] }, { model: InventoryLot, as: 'outputLot', attributes: ['id', 'lotNumber'] }] },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }
    ] });
  }
  traceLotProductionRunFindAll(lotIds) {
    return ProductionRun.findAll({ where: { outputLotId: { [Op.in]: lotIds } }, include: [
      { model: Product, as: 'product', attributes: ['id', 'name', 'sku'] },
      { model: ProductionMaterialLine, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }] }
    ] });
  }
  inspectProductionStageProductionWorkOrderFindByPk(workOrderId, transaction) {
    return ProductionWorkOrder.findByPk(workOrderId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  inspectProductionStageProductionStageInspectionFindOne(workOrderId, input, transaction) {
    return ProductionStageInspection.findOne({ where: { workOrderId, stageIndex: input.stageIndex }, transaction, lock: transaction.LOCK.UPDATE });
  }
  inspectProductionStageProductionStageInspectionCreate(workOrderId, input, values, transaction) {
    return ProductionStageInspection.create({ id: randomUUID(), workOrderId, stageIndex: input.stageIndex, ...values }, { transaction });
  }
  inspectProductionStageProductionWorkOrderFindByPk2(workOrderId, workOrderIncludes, transaction) {
    return ProductionWorkOrder.findByPk(workOrderId, { include: workOrderIncludes, transaction });
  }
  createWorkOrderProductionRecipeFindOne(input, recipeIncludes) {
    return ProductionRecipe.findOne({ where: { id: input.recipeId, active: true, approvalStatus: 'approved' }, include: recipeIncludes });
  }
  createWorkOrderInventoryLocationFindByPk(input) {
    return InventoryLocation.findByPk(input.locationId);
  }
  createWorkOrderUserFindOne(input, transaction) {
    return User.findOne({ where: { id: input.operatorId, active: true }, transaction, lock: transaction.LOCK.UPDATE });
  }
  createWorkOrderEquipmentFindAll(equipmentIds, transaction) {
    return Equipment.findAll({ where: { id: { [Op.in]: equipmentIds }, active: true }, attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });
  }
  createWorkOrderProductionWorkOrderCreate(reference, recipe, location, input, duration, equipmentIds, actorId, transaction) {
    return ProductionWorkOrder.create({ id: randomUUID(), reference, recipeId: recipe.id, recipeVersion: recipe.version,
        recipeSnapshot: recipe.toJSON(), locationId: location.id, targetQuantity: input.targetQuantity,
        scheduledAt: input.scheduledAt, estimatedDurationMinutes: duration, operatorId: input.operatorId ?? null, equipmentIds,
        notes: input.notes?.trim() || null, createdBy: actorId }, { transaction });
  }
  startWorkOrderProductionWorkOrderFindByPk(workOrderId) {
    return ProductionWorkOrder.findByPk(workOrderId);
  }
  startWorkOrderProductionWorkOrderFindByPk2(order, workOrderIncludes) {
    return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes });
  }
  cancelWorkOrderProductionWorkOrderFindByPk(workOrderId) {
    return ProductionWorkOrder.findByPk(workOrderId);
  }
  cancelWorkOrderProductionWorkOrderFindByPk2(order, workOrderIncludes) {
    return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes });
  }
  completeWorkOrderProductionWorkOrderFindByPk3(workOrderId, transaction) {
    return ProductionWorkOrder.findByPk(workOrderId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  completeWorkOrderProductionStageInspectionFindAll(order, transaction) {
    return ProductionStageInspection.findAll({ where: { workOrderId: order.id }, transaction });
  }
  completeWorkOrderProductionWorkOrderFindByPk4(order, workOrderIncludes, transaction) {
    return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes, transaction });
  }
  productivitySummaryProductionRunFindAll(runIncludes) {
    return ProductionRun.findAll({
      where: { completedAt: { [Op.gte]: new Date(Date.now() - 30 * 86400000) } }, include: runIncludes,
      order: [['completedAt', 'DESC']], limit: 1000
    });
  }
  decideQualityProductionRunFindByPk(runId, transaction) {
    return ProductionRun.findByPk(runId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  decideQualityInventoryLotFindByPk(run, transaction) {
    return InventoryLot.findByPk(run.outputLotId, { transaction });
  }
  decideQualityInventoryLotFindByPk2(byproduct, transaction) {
    return InventoryLot.findByPk(byproduct.lotId, { transaction });
  }
  decideQualityProductionRunFindByPk2(run, runIncludes, transaction) {
    return ProductionRun.findByPk(run.id, { include: runIncludes, transaction });
  }
}
