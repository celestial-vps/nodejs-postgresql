import { randomUUID } from 'node:crypto';
import { inventoryService } from './inventory-service.js';
import { AppError } from '../utils/errors.js';
import { ProductionRepository } from '../repositories/production-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
import { ProductionDataRepository } from '../repositories/production-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ProductionDataRepository();
const sqlRepository = new ProductionRepository();

const runIncludes = dataRepository.moduleCondition();

const recipeIncludes = dataRepository.moduleCondition2();

const workOrderIncludes = dataRepository.moduleCondition3(recipeIncludes);

async function expandRecipe(recipeId, outputQuantity, transaction, stack = [], rootSnapshot = null) {
  const id = String(recipeId);
  if (stack.includes(id)) throw new AppError(409, 'PRODUCTION_RECIPE_COMPONENT_CYCLE', 'Komponen resep membentuk siklus yang tidak valid');
  const recipe = rootSnapshot ?? await dataRepository.expandRecipeProductionRecipeFindByPk(recipeId, recipeIncludes, transaction);
  if (!recipe || !recipe.active || recipe.approvalStatus !== 'approved') throw new AppError(409, 'PRODUCTION_RECIPE_COMPONENT_UNAVAILABLE', 'Semua resep bertingkat harus aktif dan disetujui');
  const factor = Number(outputQuantity) / Number(recipe.outputQuantity);
  const accumulated = new Map();
  for (const line of recipe.materials) {
    const key = String(line.rawMaterialId);
    const current = accumulated.get(key) ?? { rawMaterialId: line.rawMaterialId, quantity: 0, substituteMaterialIds: new Set() };
    current.quantity += Number(line.quantity) * factor;
    for (const substituteId of line.substituteMaterialIds ?? []) current.substituteMaterialIds.add(String(substituteId));
    accumulated.set(key, current);
  }
  for (const component of recipe.components ?? []) {
    const childLines = await expandRecipe(component.recipeId, Number(component.quantity) * factor, transaction, [...stack, id]);
    for (const line of childLines) {
      const key = String(line.rawMaterialId);
      const current = accumulated.get(key) ?? { rawMaterialId: line.rawMaterialId, quantity: 0, substituteMaterialIds: new Set() };
      current.quantity += line.quantity;
      for (const substituteId of line.substituteMaterialIds) current.substituteMaterialIds.add(substituteId);
      accumulated.set(key, current);
    }
  }
  return [...accumulated.values()].map((line) => ({
    rawMaterialId: line.rawMaterialId, quantity: Math.round(line.quantity * 1000) / 1000,
    substituteMaterialIds: [...line.substituteMaterialIds]
  }));
}

async function saveRecipeVersion(recipe, changedBy, transaction) {
  const snapshot = await dataRepository.saveRecipeVersionProductionRecipeFindByPk(recipe, recipeIncludes, transaction);
  const version = await dataRepository.saveRecipeVersionProductionRecipeVersionFindOne(recipe, transaction);
  const values = { snapshot: snapshot.toJSON(), approvalStatus: recipe.approvalStatus, changedBy, reviewedBy: null, reviewNote: null, reviewedAt: null };
  if (version) await records.update(version, values, { transaction });
  else await dataRepository.saveRecipeVersionProductionRecipeVersionCreate(recipe, values, transaction);
}

async function validateRecipeInput(input, transaction, recipeId = null) {
  const product = await dataRepository.validateRecipeInputProductFindOne(input, transaction);
  const variant = product && await dataRepository.validateRecipeInputProductVariantFindOne(product, transaction);
  if (!variant) throw new AppError(400, 'PRODUCTION_VARIANT_REQUIRED', 'Pilih product variant yang aktif');
  const materialIds = input.materials.map((line) => line.rawMaterialId);
  if (new Set(materialIds).size !== materialIds.length) throw new AppError(400, 'PRODUCTION_RECIPE_DUPLICATE_MATERIAL', 'Bahan baku dalam resep tidak boleh duplikat');
  for (const line of input.materials) {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new AppError(400, 'INVALID_MATERIAL_QUANTITY', 'Jumlah bahan baku harus lebih dari nol');
    const material = await dataRepository.validateRecipeInputRawMaterialFindByPk(line, transaction);
    if (!material?.active) throw new AppError(400, 'PRODUCTION_MATERIAL_INVALID', 'Bahan baku tidak ditemukan atau nonaktif');
    for (const substituteId of line.substituteMaterialIds ?? []) {
      if (String(substituteId) === String(line.rawMaterialId)) throw new AppError(400, 'PRODUCTION_SUBSTITUTE_DUPLICATE', 'Bahan pengganti harus berbeda dari bahan utama');
      const substitute = await dataRepository.validateRecipeInputRawMaterialFindByPk2(substituteId, transaction);
      if (!substitute?.active) throw new AppError(400, 'PRODUCTION_SUBSTITUTE_INVALID', 'Bahan pengganti tidak ditemukan atau nonaktif');
    }
  }
  const componentIds = (input.components ?? []).map((component) => String(component.recipeId));
  if (new Set(componentIds).size !== componentIds.length) throw new AppError(400, 'PRODUCTION_COMPONENT_DUPLICATE', 'Resep komponen tidak boleh duplikat');
  for (const componentId of componentIds) {
    if (recipeId && String(componentId) === String(recipeId)) throw new AppError(400, 'PRODUCTION_RECIPE_COMPONENT_CYCLE', 'Resep tidak dapat memakai dirinya sendiri sebagai komponen');
    const component = await dataRepository.validateRecipeInputProductionRecipeFindOne(componentId, transaction);
    if (!component) throw new AppError(400, 'PRODUCTION_COMPONENT_INVALID', 'Resep komponen harus aktif dan sudah disetujui');
    await expandRecipe(component.id, component.outputQuantity, transaction, recipeId ? [String(recipeId)] : []);
  }
}

export const productionService = {
  async options() {
    const [variants, materials, equipment, locations, recipes, operators] = await Promise.all(dataRepository.optionsCondition(recipeIncludes));
    return { variants: variants.map((row) => row.variantProduct), materials, equipment, locations, recipes, operators };
  },

  async listRecipes() {
    return dataRepository.listRecipesProductionRecipeFindAll(recipeIncludes);
  },

  async createRecipe(input, actorId) {
    return transactions.run(async (transaction) => {
      const id = randomUUID();
      await validateRecipeInput(input, transaction, id);
      const recipe = await dataRepository.createRecipeProductionRecipeCreate(id, input, actorId, transaction);
      await dataRepository.createRecipeProductionRecipeMaterialBulkCreate(input, recipe, transaction);
      await saveRecipeVersion(recipe, actorId, transaction);
      return dataRepository.createRecipeProductionRecipeFindByPk(recipe, recipeIncludes, transaction);
    });
  },

  async updateRecipe(recipeId, input, actorId) {
    return transactions.run(async (transaction) => {
      const recipe = await dataRepository.updateRecipeProductionRecipeFindByPk2(recipeId, transaction);
      if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
      await validateRecipeInput(input, transaction, recipeId);
      const version = recipe.approvalStatus === 'pending' ? recipe.version : recipe.version + 1;
      await records.update(recipe, {
        name: input.name.trim(), productId: input.productId, outputQuantity: input.outputQuantity,
        notes: input.notes?.trim() || null, version, approvalStatus: 'pending', approvedBy: null, approvedAt: null,
        yieldTolerancePercent: input.yieldTolerancePercent ?? 0, workInstructions: input.workInstructions?.trim() || null,
        instructionAttachments: input.instructionAttachments ?? [], steps: input.steps ?? [], components: input.components ?? []
      }, { transaction });
      await dataRepository.updateRecipeProductionRecipeMaterialDestroy(recipeId, transaction);
      await dataRepository.updateRecipeProductionRecipeMaterialBulkCreate2(input, recipeId, transaction);
      await saveRecipeVersion(recipe, actorId, transaction);
      return dataRepository.updateRecipeProductionRecipeFindByPk3(recipeId, recipeIncludes, transaction);
    });
  },

  async addRecipeAttachment(recipeId, attachmentUrl, actorId) {
    const recipe = await dataRepository.addRecipeAttachmentProductionRecipeFindByPk(recipeId, recipeIncludes);
    if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
    return this.updateRecipe(recipeId, {
      name: recipe.name, productId: recipe.productId, outputQuantity: recipe.outputQuantity,
      notes: recipe.notes, yieldTolerancePercent: recipe.yieldTolerancePercent,
      workInstructions: recipe.workInstructions, steps: recipe.steps, components: recipe.components,
      instructionAttachments: [...(recipe.instructionAttachments ?? []), attachmentUrl],
      materials: recipe.materials.map((line) => ({ rawMaterialId: line.rawMaterialId, quantity: line.quantity, substituteMaterialIds: line.substituteMaterialIds ?? [] }))
    }, actorId);
  },

  async decideRecipeApproval(recipeId, input, actorId) {
    return transactions.run(async (transaction) => {
      const recipe = await dataRepository.decideRecipeApprovalProductionRecipeFindByPk4(recipeId, transaction);
      if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
      if (recipe.approvalStatus !== 'pending') throw new AppError(409, 'PRODUCTION_RECIPE_ALREADY_REVIEWED', 'Versi resep ini sudah ditinjau');
      const version = await dataRepository.decideRecipeApprovalProductionRecipeVersionFindOne(recipeId, recipe, transaction);
      if (version?.changedBy && String(version.changedBy) === String(actorId)) throw new AppError(403, 'PRODUCTION_RECIPE_SELF_APPROVAL', 'Admin lain harus meninjau resep yang Anda ubah');
      await records.update(recipe, { approvalStatus: input.status, approvedBy: input.status === 'approved' ? actorId : null, approvedAt: input.status === 'approved' ? new Date() : null }, { transaction });
      await records.update(version, { approvalStatus: input.status, reviewedBy: actorId, reviewNote: input.note?.trim() || null, reviewedAt: new Date() }, { transaction });
      return dataRepository.decideRecipeApprovalProductionRecipeFindByPk5(recipeId, recipeIncludes, transaction);
    });
  },

  async setRecipeActive(recipeId, active) {
    const recipe = await dataRepository.setRecipeActiveProductionRecipeFindByPk(recipeId);
    if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
    await records.update(recipe, { active });
    return dataRepository.setRecipeActiveProductionRecipeFindByPk2(recipeId, recipeIncludes);
  },

  async list() {
    const runs = await dataRepository.listProductionRunFindAll(runIncludes);
    return runs.map((run) => ({ ...run.toJSON(), toleranceExceeded: Boolean(run.recipe && Math.abs(Number(run.yieldVariancePercent ?? 0)) > Number(run.recipe.yieldTolerancePercent ?? 0)) }));
  },

  async create(input, actorId, branchIds = null, existingTransaction = null) {
    const outputQuantity = Number(input.quantity);
    const targetQuantity = Number(input.targetQuantity ?? input.quantity);
    if (!Number.isFinite(outputQuantity) || outputQuantity <= 0 || !Number.isFinite(targetQuantity) || targetQuantity <= 0) {
      throw new AppError(400, 'INVALID_QUANTITY', 'Jumlah hasil aktual dan target harus lebih dari nol');
    }
    const writeRun = async (transaction) => {
      let recipe = null;
      let productId = input.productId;
      let expectedMaterials = input.materials ?? [];
      if (input.recipeId) {
        recipe = input.recipeSnapshot ?? await dataRepository.writeRunProductionRecipeFindOne(input, recipeIncludes, transaction);
        if (!recipe) throw new AppError(400, 'PRODUCTION_RECIPE_INVALID', 'Resep tidak ditemukan, nonaktif, atau belum disetujui');
        if (!input.recipeSnapshot && input.recipeVersion && Number(input.recipeVersion) !== Number(recipe.version)) throw new AppError(409, 'PRODUCTION_RECIPE_VERSION_CHANGED', 'Versi resep berubah setelah perintah kerja dibuat; buat perintah kerja baru');
        if (input.productId && String(input.productId) !== String(recipe.productId)) throw new AppError(400, 'PRODUCTION_RECIPE_PRODUCT_MISMATCH', 'Produk hasil tidak sesuai dengan resep');
        productId = recipe.productId;
        expectedMaterials = await expandRecipe(recipe.id, targetQuantity, transaction, [], input.recipeSnapshot ?? null);
      }
      const productVariant = await dataRepository.writeRunProductVariantFindOne(productId, transaction);
      if (!productVariant) throw new AppError(400, 'PRODUCTION_VARIANT_REQUIRED', 'Pilih product variant yang aktif');
      const actualMaterials = input.actualMaterials ?? expectedMaterials;
      if (!Array.isArray(actualMaterials) || !actualMaterials.length) throw new AppError(400, 'PRODUCTION_MATERIALS_REQUIRED', 'Produksi memerlukan pemakaian minimal satu bahan baku');
      if (recipe) {
        const allowedIds = new Set(expectedMaterials.flatMap((line) => [String(line.rawMaterialId), ...line.substituteMaterialIds.map(String)]));
        if (actualMaterials.some((line) => !allowedIds.has(String(line.rawMaterialId)))) throw new AppError(400, 'PRODUCTION_SUBSTITUTE_NOT_APPROVED', 'Bahan aktual harus bahan resep atau penggantinya yang sudah disetujui');
        for (const expected of expectedMaterials) {
          if (!actualMaterials.some((line) => String(line.rawMaterialId) === String(expected.rawMaterialId) || expected.substituteMaterialIds.map(String).includes(String(line.rawMaterialId)))) {
            throw new AppError(400, 'PRODUCTION_EXPECTED_MATERIAL_MISSING', 'Setiap bahan resep harus dipakai atau diganti dengan bahan pengganti yang disetujui');
          }
        }
      }
      const sourceLocation = await dataRepository.writeRunInventoryLocationFindByPk(input, transaction);
      if (!sourceLocation?.active || sourceLocation.locationType !== 'storage') throw new AppError(400, 'PRODUCTION_STORAGE_REQUIRED', 'Pilih lokasi penyimpanan aktif untuk bahan baku');
      const quarantine = await dataRepository.writeRunInventoryLocationFindOne(sourceLocation, transaction);
      if (!quarantine) throw new AppError(409, 'PRODUCTION_QC_LOCATION_REQUIRED', 'Gudang ini belum memiliki lokasi karantina untuk pemeriksaan hasil produksi');
      const reference = input.reference?.trim() || `PROD-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const variance = ((outputQuantity - targetQuantity) / targetQuantity) * 100;
      const startedAt = input.startedAt ? new Date(input.startedAt) : new Date();
      const completedAt = input.completedAt ? new Date(input.completedAt) : new Date();
      const run = await dataRepository.writeRunProductionRunCreate(reference, sourceLocation, recipe, productId, outputQuantity, targetQuantity, variance, input, startedAt, completedAt, actorId, expectedMaterials, actualMaterials, transaction);
      let totalCost = 0;
      const materialLines = [];
      for (const line of actualMaterials) {
        const amount = Number(line.quantity);
        if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, 'INVALID_MATERIAL_QUANTITY', 'Jumlah bahan baku aktual harus lebih dari nol');
        const material = await dataRepository.writeRunRawMaterialFindByPk(line, transaction);
        if (!material?.active) throw new AppError(400, 'PRODUCTION_MATERIAL_INVALID', 'Bahan baku tidak ditemukan atau nonaktif');
        const movement = await inventoryService.writeOff({ inventoryType: 'raw-material', rawMaterialId: material.id, locationId: sourceLocation.id, quantity: amount, reference, reason: 'production' }, actorId, transaction, branchIds);
        totalCost += Number(movement.totalCost);
        materialLines.push({ id: randomUUID(), productionRunId: run.id, rawMaterialId: material.id, quantity: amount, unitCost: Number(movement.unitCost), sourceEventId: movement.eventId, sourceLots: movement.allocations });
      }
      for (const wasteLine of input.waste ?? []) {
        const consumed = materialLines.find((line) => String(line.rawMaterialId) === String(wasteLine.rawMaterialId));
        if (!consumed || Number(wasteLine.quantity) <= 0 || Number(wasteLine.quantity) > Number(consumed.quantity)) throw new AppError(400, 'PRODUCTION_WASTE_INVALID', 'Limbah harus berasal dari bahan yang dipakai dan tidak boleh melebihi pemakaiannya');
      }
      const equipmentIds = [...new Set(input.equipmentIds ?? [])];
      for (const equipmentId of equipmentIds) {
        const equipment = await dataRepository.writeRunEquipmentFindByPk(equipmentId, transaction);
        if (!equipment?.active || equipment.status !== 'active') throw new AppError(400, 'PRODUCTION_EQUIPMENT_INVALID', 'Peralatan tidak tersedia atau sedang dalam perawatan');
      }
      const byproductLines = [];
      for (const [index, byproduct] of (input.byproducts ?? []).entries()) {
        const variant = await dataRepository.writeRunProductVariantFindOne2(byproduct, transaction);
        if (!variant || Number(byproduct.quantity) <= 0) throw new AppError(400, 'PRODUCTION_BYPRODUCT_INVALID', 'Produk sampingan harus produk aktif dengan jumlah positif');
        byproductLines.push({ itemType: 'product', itemId: byproduct.productId, quantity: byproduct.quantity, unitCost: 0, lotNumber: `BY-${reference}-${index + 1}` });
      }
      await dataRepository.writeRunProductionMaterialLineBulkCreate(materialLines, transaction);
      if (equipmentIds.length) await dataRepository.writeRunProductionEquipmentLineBulkCreate(equipmentIds, run, transaction);
      const output = await inventoryService.receive({
        locationId: quarantine.id, eventType: 'receipt', reference,
        notes: `Hasil produksi menunggu QC ${reference}`, accountingManaged: false,
        lines: [{ itemType: 'product', itemId: productId, quantity: outputQuantity, unitCost: totalCost / outputQuantity, lotNumber: `PROD-${reference}` }, ...byproductLines]
      }, actorId, transaction, branchIds);
      const byproductRecords = output.lines.slice(1).map((line, index) => ({ ...input.byproducts[index], lotId: line.lot.id }));
      await records.update(run, { outputEventId: output.eventId, outputLotId: output.lines[0].lot.id, byproducts: byproductRecords }, { transaction });
      return { ...run.toJSON(), outputLot: output.lines[0].lot, qcStatus: 'pending', unitCost: totalCost / outputQuantity, toleranceExceeded: Boolean(recipe && Math.abs(variance) > Number(recipe.yieldTolerancePercent)) };
    };
    return existingTransaction ? writeRun(existingTransaction) : transactions.run(writeRun);
  },

  async listWorkOrders() {
    return dataRepository.listWorkOrdersProductionWorkOrderFindAll(workOrderIncludes);
  },

  async materialRequirements() {
    const orders = await dataRepository.materialRequirementsProductionWorkOrderFindAll();
    const requirements = new Map();
    for (const order of orders) {
      const lines = await expandRecipe(order.recipeId, order.targetQuantity, null, [], order.recipeSnapshot);
      for (const line of lines) {
        const key = `${order.locationId}:${line.rawMaterialId}`;
        const row = requirements.get(key) ?? { rawMaterialId: line.rawMaterialId, locationId: order.locationId, requiredQuantity: 0, workOrderCount: 0 };
        row.requiredQuantity += line.quantity;
        row.workOrderCount += 1;
        requirements.set(key, row);
      }
    }
    const result = [];
    for (const row of requirements.values()) {
      const [material, balance] = await Promise.all([
        dataRepository.materialRequirementsRawMaterialFindByPk(row),
        dataRepository.materialRequirementsInventoryBalanceFindOne(row)
      ]);
      const availableQuantity = Math.max(0, Number(balance?.onHand ?? 0) - Number(balance?.reserved ?? 0));
      result.push({ ...row, material, availableQuantity, shortageQuantity: Math.max(0, row.requiredQuantity - availableQuantity) });
    }
    return { pendingWorkOrders: orders.length, requirements: result.sort((a, b) => b.shortageQuantity - a.shortageQuantity) };
  },

  async traceLot(lotNumber) {
    const lots = await dataRepository.traceLotInventoryLotFindAll(lotNumber);
    if (!lots.length) throw new AppError(404, 'PRODUCTION_LOT_NOT_FOUND', 'Nomor lot tidak ditemukan');
    const lotIds = lots.map((lot) => String(lot.id));
    const consumedLines = await dataRepository.traceLotProductionMaterialLineFindAll(lotIds);
    const outputRuns = await dataRepository.traceLotProductionRunFindAll(lotIds);
    return { lots, consumedInBatches: consumedLines, producedBatches: outputRuns };
  },

  async inspectProductionStage(workOrderId, input, actorId) {
    return transactions.run(async (transaction) => {
      const order = await dataRepository.inspectProductionStageProductionWorkOrderFindByPk(workOrderId, transaction);
      if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
      if (order.status !== 'in_progress') throw new AppError(409, 'PRODUCTION_STAGE_QC_STATE', 'QC tahap hanya dapat dicatat saat produksi berjalan');
      const stages = order.recipeSnapshot?.steps ?? [];
      const stage = stages[input.stageIndex];
      if (!stage) throw new AppError(400, 'PRODUCTION_STAGE_QC_INVALID', 'Tahap tidak ditemukan pada snapshot resep');
      const values = { stageName: stage.name, status: input.status, measurements: input.measurements ?? {}, note: input.note?.trim() || null, inspectedBy: actorId, inspectedAt: new Date() };
      const existing = await dataRepository.inspectProductionStageProductionStageInspectionFindOne(workOrderId, input, transaction);
      if (existing) await records.update(existing, values, { transaction });
      else await dataRepository.inspectProductionStageProductionStageInspectionCreate(workOrderId, input, values, transaction);
      return dataRepository.inspectProductionStageProductionWorkOrderFindByPk2(workOrderId, workOrderIncludes, transaction);
    });
  },

  async createWorkOrder(input, actorId) {
    const recipe = await dataRepository.createWorkOrderProductionRecipeFindOne(input, recipeIncludes);
    if (!recipe) throw new AppError(400, 'PRODUCTION_RECIPE_INVALID', 'Perintah kerja harus memakai resep aktif yang disetujui');
    const location = await dataRepository.createWorkOrderInventoryLocationFindByPk(input);
    if (!location?.active || location.locationType !== 'storage') throw new AppError(400, 'PRODUCTION_STORAGE_REQUIRED', 'Pilih lokasi penyimpanan aktif');
    const duration = input.estimatedDurationMinutes ?? 60;
    return transactions.run(async (transaction) => {
      const equipmentIds = input.equipmentIds ?? [];
      if (input.operatorId) {
        const operator = await dataRepository.createWorkOrderUserFindOne(input, transaction);
        if (!operator) throw new AppError(400, 'PRODUCTION_OPERATOR_INVALID', 'Operator tidak ditemukan atau nonaktif');
      }
      if (equipmentIds.length) {
        const activeEquipment = await dataRepository.createWorkOrderEquipmentFindAll(equipmentIds, transaction);
        if (activeEquipment.length !== equipmentIds.length) throw new AppError(400, 'PRODUCTION_EQUIPMENT_INVALID', 'Satu atau lebih mesin/peralatan tidak aktif');
      }
      if (input.operatorId || equipmentIds.length) {
        const conflict = await sqlRepository.statement({ operatorId: input.operatorId ?? null, equipmentIds, scheduledAt: input.scheduledAt, duration }, transaction);
        if (conflict) throw new AppError(409, 'PRODUCTION_RESOURCE_CAPACITY_CONFLICT', `Operator atau mesin sudah dipesan oleh perintah kerja ${conflict.reference} pada waktu tersebut`);
      }
      const reference = `WO-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      return dataRepository.createWorkOrderProductionWorkOrderCreate(reference, recipe, location, input, duration, equipmentIds, actorId, transaction);
    });
  },

  async startWorkOrder(workOrderId) {
    const order = await dataRepository.startWorkOrderProductionWorkOrderFindByPk(workOrderId);
    if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
    if (order.status !== 'scheduled') throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Hanya perintah kerja terjadwal yang dapat dimulai');
    await records.update(order, { status: 'in_progress', startedAt: new Date() });
    return dataRepository.startWorkOrderProductionWorkOrderFindByPk2(order, workOrderIncludes);
  },

  async cancelWorkOrder(workOrderId) {
    const order = await dataRepository.cancelWorkOrderProductionWorkOrderFindByPk(workOrderId);
    if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
    if (!['scheduled', 'in_progress'].includes(order.status)) throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Perintah kerja ini tidak dapat dibatalkan');
    await records.update(order, { status: 'cancelled' });
    return dataRepository.cancelWorkOrderProductionWorkOrderFindByPk2(order, workOrderIncludes);
  },

  async completeWorkOrder(workOrderId, input, actorId, branchIds = null) {
    return transactions.run(async (transaction) => {
      const order = await dataRepository.completeWorkOrderProductionWorkOrderFindByPk3(workOrderId, transaction);
      if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
      if (order.status !== 'in_progress') throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Mulai perintah kerja sebelum mencatat hasil');
      if (!order.recipeSnapshot || Number(order.recipeSnapshot.version) !== Number(order.recipeVersion)) throw new AppError(409, 'PRODUCTION_RECIPE_SNAPSHOT_MISSING', 'Snapshot resep perintah kerja tidak tersedia');
      const requiredStageCount = order.recipeSnapshot.steps?.length ?? 0;
      if (requiredStageCount) {
        const inspections = await dataRepository.completeWorkOrderProductionStageInspectionFindAll(order, transaction);
        const passedIndexes = new Set(inspections.filter((inspection) => inspection.status === 'passed').map((inspection) => Number(inspection.stageIndex)));
        if (Array.from({ length: requiredStageCount }, (_, index) => index).some((index) => !passedIndexes.has(index))) {
          throw new AppError(409, 'PRODUCTION_STAGE_QC_INCOMPLETE', 'Semua tahap resep harus lulus QC sebelum batch diselesaikan');
        }
      }
      const run = await this.create({
        recipeId: order.recipeId, recipeVersion: order.recipeVersion, recipeSnapshot: order.recipeSnapshot, locationId: order.locationId,
        targetQuantity: order.targetQuantity, quantity: input.actualQuantity, actualMaterials: input.actualMaterials,
        byproducts: input.byproducts, waste: input.waste, operatorId: order.operatorId,
        startedAt: order.startedAt, completedAt: new Date(), reference: order.reference,
        notes: input.notes?.trim() || order.notes
      }, actorId, branchIds, transaction);
      await records.update(order, { status: 'completed', completedAt: new Date(), productionRunId: run.id }, { transaction });
      return dataRepository.completeWorkOrderProductionWorkOrderFindByPk4(order, workOrderIncludes, transaction);
    });
  },

  async productivitySummary() {
    const rows = await dataRepository.productivitySummaryProductionRunFindAll(runIncludes);
    const totalMaterialCost = rows.reduce((sum, run) => sum + run.materials.reduce((lineSum, line) => lineSum + Number(line.quantity) * Number(line.unitCost), 0), 0);
    const targetOutput = rows.reduce((sum, run) => sum + Number(run.targetQuantity ?? run.quantity), 0);
    const actualOutput = rows.reduce((sum, run) => sum + Number(run.quantity), 0);
    return {
      periodDays: 30, totalBatches: rows.length, targetOutput, actualOutput,
      averageYieldVariancePercent: rows.length ? rows.reduce((sum, run) => sum + Number(run.yieldVariancePercent ?? 0), 0) / rows.length : 0,
      totalMaterialCost, materialCostPerOutputUnit: actualOutput ? totalMaterialCost / actualOutput : 0,
      byproducts: rows.reduce((sum, run) => sum + (run.byproducts?.length ?? 0), 0),
      wasteQuantity: rows.reduce((sum, run) => sum + (run.waste ?? []).reduce((lineSum, line) => lineSum + Number(line.quantity), 0), 0)
    };
  },

  async decideQuality(runId, input, actorId, branchIds = null) {
    return transactions.run(async (transaction) => {
      const run = await dataRepository.decideQualityProductionRunFindByPk(runId, transaction);
      if (!run) throw new AppError(404, 'PRODUCTION_RUN_NOT_FOUND', 'Batch produksi tidak ditemukan');
      if (run.qcStatus !== 'pending') throw new AppError(409, 'PRODUCTION_QC_ALREADY_DECIDED', 'QC batch ini sudah diputuskan');
      if (input.status === 'passed') {
        const quarantineLot = await dataRepository.decideQualityInventoryLotFindByPk(run, transaction);
        if (!quarantineLot) throw new AppError(409, 'PRODUCTION_OUTPUT_LOT_NOT_FOUND', 'Lot hasil produksi tidak ditemukan');
        const lines = [{ itemType: 'product', itemId: run.productId, quantity: run.quantity }];
        for (const byproduct of run.byproducts ?? []) {
          if (!byproduct.lotId) continue;
          const lot = await dataRepository.decideQualityInventoryLotFindByPk2(byproduct, transaction);
          if (lot) lines.push({ itemType: 'product', itemId: byproduct.productId, quantity: byproduct.quantity });
        }
        await inventoryService.transfer({
          fromLocationId: quarantineLot.locationId, toLocationId: run.locationId,
          reference: `QC-${run.reference}`, notes: `QC lulus untuk batch ${run.reference}`, allowQuarantine: true,
          lines
        }, actorId, transaction, branchIds);
      }
      await records.update(run, { qcStatus: input.status, qcNote: input.note?.trim() || null, qcBy: actorId, qcAt: new Date() }, { transaction });
      return dataRepository.decideQualityProductionRunFindByPk2(run, runIncludes, transaction);
    });
  }
};
