import { randomUUID } from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  Equipment, InventoryBalance, InventoryLocation, InventoryLot, Product, ProductVariant, ProductionEquipmentLine,
  ProductionMaterialLine, ProductionRecipe, ProductionRecipeMaterial, ProductionRecipeVersion, ProductionRun, ProductionStageInspection,
  ProductionWorkOrder, RawMaterial, User
} from '../config/models.js';
import { inventoryService } from './inventory-service.js';
import { AppError } from '../utils/errors.js';

const runIncludes = [
  { model: Product, as: 'product', attributes: ['id', 'name', 'sku', 'unit'] },
  { model: ProductionMaterialLine, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku', 'unit'] }] },
  { model: ProductionEquipmentLine, as: 'equipment', include: [{ model: Equipment, as: 'equipmentRecord', attributes: ['id', 'name', 'assetTag'] }] },
  { model: InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
  { model: ProductionRecipe, as: 'recipe', attributes: ['id', 'name', 'yieldTolerancePercent'] },
  { model: User, as: 'operator', attributes: ['id', 'name', 'employeeCode'] },
  { model: InventoryLot, as: 'outputLot', attributes: ['id', 'lotNumber', 'locationId'] }
];

const recipeIncludes = [
  { model: Product, as: 'product', attributes: ['id', 'name', 'sku', 'unit'] },
  { model: ProductionRecipeMaterial, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku', 'unit', 'active'] }] }
];

const workOrderIncludes = [
  { model: ProductionRecipe, as: 'recipe', include: recipeIncludes },
  { model: InventoryLocation, as: 'location', attributes: ['id', 'name', 'code'] },
  { model: User, as: 'operator', attributes: ['id', 'name', 'employeeCode'] },
  { model: ProductionRun, as: 'productionRun', attributes: ['id', 'reference', 'quantity', 'targetQuantity', 'yieldVariancePercent', 'qcStatus'] },
  { model: ProductionStageInspection, as: 'stageInspections', attributes: ['id', 'stageIndex', 'stageName', 'status', 'measurements', 'note', 'inspectedBy', 'inspectedAt'] }
];

async function expandRecipe(recipeId, outputQuantity, transaction, stack = [], rootSnapshot = null) {
  const id = String(recipeId);
  if (stack.includes(id)) throw new AppError(409, 'PRODUCTION_RECIPE_COMPONENT_CYCLE', 'Komponen resep membentuk siklus yang tidak valid');
  const recipe = rootSnapshot ?? await ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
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
  const snapshot = await ProductionRecipe.findByPk(recipe.id, { include: recipeIncludes, transaction });
  const version = await ProductionRecipeVersion.findOne({ where: { recipeId: recipe.id, version: recipe.version }, transaction });
  const values = { snapshot: snapshot.toJSON(), approvalStatus: recipe.approvalStatus, changedBy, reviewedBy: null, reviewNote: null, reviewedAt: null };
  if (version) await version.update(values, { transaction });
  else await ProductionRecipeVersion.create({ id: randomUUID(), recipeId: recipe.id, version: recipe.version, ...values }, { transaction });
}

async function validateRecipeInput(input, transaction, recipeId = null) {
  const product = await Product.findOne({ where: { id: input.productId, active: true }, transaction });
  const variant = product && await ProductVariant.findOne({ where: { variantProductId: product.id }, transaction });
  if (!variant) throw new AppError(400, 'PRODUCTION_VARIANT_REQUIRED', 'Pilih product variant yang aktif');
  const materialIds = input.materials.map((line) => line.rawMaterialId);
  if (new Set(materialIds).size !== materialIds.length) throw new AppError(400, 'PRODUCTION_RECIPE_DUPLICATE_MATERIAL', 'Bahan baku dalam resep tidak boleh duplikat');
  for (const line of input.materials) {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new AppError(400, 'INVALID_MATERIAL_QUANTITY', 'Jumlah bahan baku harus lebih dari nol');
    const material = await RawMaterial.findByPk(line.rawMaterialId, { transaction });
    if (!material?.active) throw new AppError(400, 'PRODUCTION_MATERIAL_INVALID', 'Bahan baku tidak ditemukan atau nonaktif');
    for (const substituteId of line.substituteMaterialIds ?? []) {
      if (String(substituteId) === String(line.rawMaterialId)) throw new AppError(400, 'PRODUCTION_SUBSTITUTE_DUPLICATE', 'Bahan pengganti harus berbeda dari bahan utama');
      const substitute = await RawMaterial.findByPk(substituteId, { transaction });
      if (!substitute?.active) throw new AppError(400, 'PRODUCTION_SUBSTITUTE_INVALID', 'Bahan pengganti tidak ditemukan atau nonaktif');
    }
  }
  const componentIds = (input.components ?? []).map((component) => String(component.recipeId));
  if (new Set(componentIds).size !== componentIds.length) throw new AppError(400, 'PRODUCTION_COMPONENT_DUPLICATE', 'Resep komponen tidak boleh duplikat');
  for (const componentId of componentIds) {
    if (recipeId && String(componentId) === String(recipeId)) throw new AppError(400, 'PRODUCTION_RECIPE_COMPONENT_CYCLE', 'Resep tidak dapat memakai dirinya sendiri sebagai komponen');
    const component = await ProductionRecipe.findOne({ where: { id: componentId, active: true, approvalStatus: 'approved' }, transaction });
    if (!component) throw new AppError(400, 'PRODUCTION_COMPONENT_INVALID', 'Resep komponen harus aktif dan sudah disetujui');
    await expandRecipe(component.id, component.outputQuantity, transaction, recipeId ? [String(recipeId)] : []);
  }
}

export const productionService = {
  async options() {
    const [variants, materials, equipment, locations, recipes, operators] = await Promise.all([
      ProductVariant.findAll({ include: [{ model: Product, as: 'variantProduct', where: { active: true }, attributes: ['id', 'name', 'sku', 'unit', 'stock'] }], order: [[{ model: Product, as: 'variantProduct' }, 'name', 'ASC']] }),
      RawMaterial.findAll({ where: { active: true }, attributes: ['id', 'name', 'sku', 'unit', 'stock', 'unitCost'], order: [['name', 'ASC']] }),
      Equipment.findAll({ where: { active: true, status: 'active' }, attributes: ['id', 'name', 'assetTag', 'category'], order: [['name', 'ASC']] }),
      InventoryLocation.findAll({ where: { active: true, locationType: 'storage' }, attributes: ['id', 'name', 'code', 'warehouseId'], order: [['name', 'ASC']] }),
      ProductionRecipe.findAll({ include: recipeIncludes, order: [['name', 'ASC']] }),
      User.findAll({ where: { active: true }, attributes: ['id', 'name', 'employeeCode', 'role'], order: [['name', 'ASC']] })
    ]);
    return { variants: variants.map((row) => row.variantProduct), materials, equipment, locations, recipes, operators };
  },

  async listRecipes() {
    return ProductionRecipe.findAll({ include: [...recipeIncludes, { model: ProductionRecipeVersion, as: 'versions', attributes: ['id', 'version', 'snapshot', 'approvalStatus', 'changedBy', 'reviewedBy', 'reviewNote', 'createdAt', 'reviewedAt'], order: [['version', 'DESC']] }], order: [['active', 'DESC'], ['name', 'ASC']] });
  },

  async createRecipe(input, actorId) {
    return sequelize.transaction(async (transaction) => {
      const id = randomUUID();
      await validateRecipeInput(input, transaction, id);
      const recipe = await ProductionRecipe.create({
        id, name: input.name.trim(), productId: input.productId,
        outputQuantity: input.outputQuantity, notes: input.notes?.trim() || null, createdBy: actorId,
        version: 1, approvalStatus: 'pending', active: true, yieldTolerancePercent: input.yieldTolerancePercent ?? 0,
        workInstructions: input.workInstructions?.trim() || null, instructionAttachments: input.instructionAttachments ?? [],
        steps: input.steps ?? [], components: input.components ?? []
      }, { transaction });
      await ProductionRecipeMaterial.bulkCreate(input.materials.map((line) => ({
        id: randomUUID(), recipeId: recipe.id, rawMaterialId: line.rawMaterialId, quantity: line.quantity,
        substituteMaterialIds: line.substituteMaterialIds ?? []
      })), { transaction });
      await saveRecipeVersion(recipe, actorId, transaction);
      return ProductionRecipe.findByPk(recipe.id, { include: recipeIncludes, transaction });
    });
  },

  async updateRecipe(recipeId, input, actorId) {
    return sequelize.transaction(async (transaction) => {
      const recipe = await ProductionRecipe.findByPk(recipeId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
      await validateRecipeInput(input, transaction, recipeId);
      const version = recipe.approvalStatus === 'pending' ? recipe.version : recipe.version + 1;
      await recipe.update({
        name: input.name.trim(), productId: input.productId, outputQuantity: input.outputQuantity,
        notes: input.notes?.trim() || null, version, approvalStatus: 'pending', approvedBy: null, approvedAt: null,
        yieldTolerancePercent: input.yieldTolerancePercent ?? 0, workInstructions: input.workInstructions?.trim() || null,
        instructionAttachments: input.instructionAttachments ?? [], steps: input.steps ?? [], components: input.components ?? []
      }, { transaction });
      await ProductionRecipeMaterial.destroy({ where: { recipeId }, transaction });
      await ProductionRecipeMaterial.bulkCreate(input.materials.map((line) => ({
        id: randomUUID(), recipeId, rawMaterialId: line.rawMaterialId, quantity: line.quantity,
        substituteMaterialIds: line.substituteMaterialIds ?? []
      })), { transaction });
      await saveRecipeVersion(recipe, actorId, transaction);
      return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
    });
  },

  async addRecipeAttachment(recipeId, attachmentUrl, actorId) {
    const recipe = await ProductionRecipe.findByPk(recipeId, { include: recipeIncludes });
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
    return sequelize.transaction(async (transaction) => {
      const recipe = await ProductionRecipe.findByPk(recipeId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
      if (recipe.approvalStatus !== 'pending') throw new AppError(409, 'PRODUCTION_RECIPE_ALREADY_REVIEWED', 'Versi resep ini sudah ditinjau');
      const version = await ProductionRecipeVersion.findOne({ where: { recipeId, version: recipe.version }, transaction, lock: transaction.LOCK.UPDATE });
      if (version?.changedBy && String(version.changedBy) === String(actorId)) throw new AppError(403, 'PRODUCTION_RECIPE_SELF_APPROVAL', 'Admin lain harus meninjau resep yang Anda ubah');
      await recipe.update({ approvalStatus: input.status, approvedBy: input.status === 'approved' ? actorId : null, approvedAt: input.status === 'approved' ? new Date() : null }, { transaction });
      await version?.update({ approvalStatus: input.status, reviewedBy: actorId, reviewNote: input.note?.trim() || null, reviewedAt: new Date() }, { transaction });
      return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes, transaction });
    });
  },

  async setRecipeActive(recipeId, active) {
    const recipe = await ProductionRecipe.findByPk(recipeId);
    if (!recipe) throw new AppError(404, 'PRODUCTION_RECIPE_NOT_FOUND', 'Resep produksi tidak ditemukan');
    await recipe.update({ active });
    return ProductionRecipe.findByPk(recipeId, { include: recipeIncludes });
  },

  async list() {
    const runs = await ProductionRun.findAll({ include: runIncludes, order: [['createdAt', 'DESC']], limit: 100 });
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
        recipe = input.recipeSnapshot ?? await ProductionRecipe.findOne({ where: { id: input.recipeId, active: true, approvalStatus: 'approved' }, include: recipeIncludes, transaction, lock: transaction.LOCK.UPDATE });
        if (!recipe) throw new AppError(400, 'PRODUCTION_RECIPE_INVALID', 'Resep tidak ditemukan, nonaktif, atau belum disetujui');
        if (!input.recipeSnapshot && input.recipeVersion && Number(input.recipeVersion) !== Number(recipe.version)) throw new AppError(409, 'PRODUCTION_RECIPE_VERSION_CHANGED', 'Versi resep berubah setelah perintah kerja dibuat; buat perintah kerja baru');
        if (input.productId && String(input.productId) !== String(recipe.productId)) throw new AppError(400, 'PRODUCTION_RECIPE_PRODUCT_MISMATCH', 'Produk hasil tidak sesuai dengan resep');
        productId = recipe.productId;
        expectedMaterials = await expandRecipe(recipe.id, targetQuantity, transaction, [], input.recipeSnapshot ?? null);
      }
      const productVariant = await ProductVariant.findOne({ where: { variantProductId: productId }, include: [{ model: Product, as: 'variantProduct', where: { active: true } }], transaction });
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
      const sourceLocation = await InventoryLocation.findByPk(input.locationId, { transaction });
      if (!sourceLocation?.active || sourceLocation.locationType !== 'storage') throw new AppError(400, 'PRODUCTION_STORAGE_REQUIRED', 'Pilih lokasi penyimpanan aktif untuk bahan baku');
      const quarantine = await InventoryLocation.findOne({ where: { warehouseId: sourceLocation.warehouseId, locationType: 'quarantine', active: true }, transaction });
      if (!quarantine) throw new AppError(409, 'PRODUCTION_QC_LOCATION_REQUIRED', 'Gudang ini belum memiliki lokasi karantina untuk pemeriksaan hasil produksi');
      const reference = input.reference?.trim() || `PROD-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const variance = ((outputQuantity - targetQuantity) / targetQuantity) * 100;
      const startedAt = input.startedAt ? new Date(input.startedAt) : new Date();
      const completedAt = input.completedAt ? new Date(input.completedAt) : new Date();
      const run = await ProductionRun.create({
        id: randomUUID(), reference, locationId: sourceLocation.id, recipeId: recipe?.id ?? null,
        recipeVersion: recipe?.version ?? null, recipeName: recipe?.name ?? null, productId, quantity: outputQuantity,
        targetQuantity, yieldVariancePercent: variance, operatorId: input.operatorId ?? null, startedAt, completedAt,
        notes: input.notes?.trim() || null, createdBy: actorId, byproducts: [], waste: input.waste ?? [],
        actualMaterialUses: { expected: expectedMaterials.map(({ rawMaterialId, quantity }) => ({ rawMaterialId, quantity })), actual: actualMaterials }
      }, { transaction });
      let totalCost = 0;
      const materialLines = [];
      for (const line of actualMaterials) {
        const amount = Number(line.quantity);
        if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, 'INVALID_MATERIAL_QUANTITY', 'Jumlah bahan baku aktual harus lebih dari nol');
        const material = await RawMaterial.findByPk(line.rawMaterialId, { transaction, lock: transaction.LOCK.UPDATE });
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
        const equipment = await Equipment.findByPk(equipmentId, { transaction });
        if (!equipment?.active || equipment.status !== 'active') throw new AppError(400, 'PRODUCTION_EQUIPMENT_INVALID', 'Peralatan tidak tersedia atau sedang dalam perawatan');
      }
      const byproductLines = [];
      for (const [index, byproduct] of (input.byproducts ?? []).entries()) {
        const variant = await ProductVariant.findOne({ where: { variantProductId: byproduct.productId }, include: [{ model: Product, as: 'variantProduct', where: { active: true } }], transaction });
        if (!variant || Number(byproduct.quantity) <= 0) throw new AppError(400, 'PRODUCTION_BYPRODUCT_INVALID', 'Produk sampingan harus produk aktif dengan jumlah positif');
        byproductLines.push({ itemType: 'product', itemId: byproduct.productId, quantity: byproduct.quantity, unitCost: 0, lotNumber: `BY-${reference}-${index + 1}` });
      }
      await ProductionMaterialLine.bulkCreate(materialLines, { transaction });
      if (equipmentIds.length) await ProductionEquipmentLine.bulkCreate(equipmentIds.map((equipmentId) => ({ id: randomUUID(), productionRunId: run.id, equipmentId })), { transaction });
      const output = await inventoryService.receive({
        locationId: quarantine.id, eventType: 'receipt', reference,
        notes: `Hasil produksi menunggu QC ${reference}`, accountingManaged: false,
        lines: [{ itemType: 'product', itemId: productId, quantity: outputQuantity, unitCost: totalCost / outputQuantity, lotNumber: `PROD-${reference}` }, ...byproductLines]
      }, actorId, transaction, branchIds);
      const byproductRecords = output.lines.slice(1).map((line, index) => ({ ...input.byproducts[index], lotId: line.lot.id }));
      await run.update({ outputEventId: output.eventId, outputLotId: output.lines[0].lot.id, byproducts: byproductRecords }, { transaction });
      return { ...run.toJSON(), outputLot: output.lines[0].lot, qcStatus: 'pending', unitCost: totalCost / outputQuantity, toleranceExceeded: Boolean(recipe && Math.abs(variance) > Number(recipe.yieldTolerancePercent)) };
    };
    return existingTransaction ? writeRun(existingTransaction) : sequelize.transaction(writeRun);
  },

  async listWorkOrders() {
    return ProductionWorkOrder.findAll({ include: workOrderIncludes, order: [['scheduledAt', 'ASC'], ['createdAt', 'DESC']], limit: 200 });
  },

  async materialRequirements() {
    const orders = await ProductionWorkOrder.findAll({ where: { status: { [Op.in]: ['scheduled', 'in_progress'] } }, order: [['scheduledAt', 'ASC']] });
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
        RawMaterial.findByPk(row.rawMaterialId, { attributes: ['id', 'name', 'sku', 'unit'] }),
        InventoryBalance.findOne({ where: { itemType: 'raw-material', rawMaterialId: row.rawMaterialId, locationId: row.locationId }, attributes: ['onHand', 'reserved'] })
      ]);
      const availableQuantity = Math.max(0, Number(balance?.onHand ?? 0) - Number(balance?.reserved ?? 0));
      result.push({ ...row, material, availableQuantity, shortageQuantity: Math.max(0, row.requiredQuantity - availableQuantity) });
    }
    return { pendingWorkOrders: orders.length, requirements: result.sort((a, b) => b.shortageQuantity - a.shortageQuantity) };
  },

  async traceLot(lotNumber) {
    const lots = await InventoryLot.findAll({ where: { lotNumber }, include: [
      { model: Product, as: 'product', attributes: ['id', 'name', 'sku'] },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }
    ] });
    if (!lots.length) throw new AppError(404, 'PRODUCTION_LOT_NOT_FOUND', 'Nomor lot tidak ditemukan');
    const lotIds = lots.map((lot) => String(lot.id));
    const consumedLines = await ProductionMaterialLine.findAll({ where: { sourceLots: { [Op.contains]: lotIds.map((lotId) => [{ lotId }]).flat() } }, include: [
      { model: ProductionRun, as: 'productionRun', include: [{ model: Product, as: 'product', attributes: ['id', 'name', 'sku'] }, { model: InventoryLot, as: 'outputLot', attributes: ['id', 'lotNumber'] }] },
      { model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }
    ] });
    const outputRuns = await ProductionRun.findAll({ where: { outputLotId: { [Op.in]: lotIds } }, include: [
      { model: Product, as: 'product', attributes: ['id', 'name', 'sku'] },
      { model: ProductionMaterialLine, as: 'materials', include: [{ model: RawMaterial, as: 'rawMaterial', attributes: ['id', 'name', 'sku'] }] }
    ] });
    return { lots, consumedInBatches: consumedLines, producedBatches: outputRuns };
  },

  async inspectProductionStage(workOrderId, input, actorId) {
    return sequelize.transaction(async (transaction) => {
      const order = await ProductionWorkOrder.findByPk(workOrderId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
      if (order.status !== 'in_progress') throw new AppError(409, 'PRODUCTION_STAGE_QC_STATE', 'QC tahap hanya dapat dicatat saat produksi berjalan');
      const stages = order.recipeSnapshot?.steps ?? [];
      const stage = stages[input.stageIndex];
      if (!stage) throw new AppError(400, 'PRODUCTION_STAGE_QC_INVALID', 'Tahap tidak ditemukan pada snapshot resep');
      const values = { stageName: stage.name, status: input.status, measurements: input.measurements ?? {}, note: input.note?.trim() || null, inspectedBy: actorId, inspectedAt: new Date() };
      const existing = await ProductionStageInspection.findOne({ where: { workOrderId, stageIndex: input.stageIndex }, transaction, lock: transaction.LOCK.UPDATE });
      if (existing) await existing.update(values, { transaction });
      else await ProductionStageInspection.create({ id: randomUUID(), workOrderId, stageIndex: input.stageIndex, ...values }, { transaction });
      return ProductionWorkOrder.findByPk(workOrderId, { include: workOrderIncludes, transaction });
    });
  },

  async createWorkOrder(input, actorId) {
    const recipe = await ProductionRecipe.findOne({ where: { id: input.recipeId, active: true, approvalStatus: 'approved' }, include: recipeIncludes });
    if (!recipe) throw new AppError(400, 'PRODUCTION_RECIPE_INVALID', 'Perintah kerja harus memakai resep aktif yang disetujui');
    const location = await InventoryLocation.findByPk(input.locationId);
    if (!location?.active || location.locationType !== 'storage') throw new AppError(400, 'PRODUCTION_STORAGE_REQUIRED', 'Pilih lokasi penyimpanan aktif');
    if (input.operatorId && !await User.findOne({ where: { id: input.operatorId, active: true } })) throw new AppError(400, 'PRODUCTION_OPERATOR_INVALID', 'Operator tidak ditemukan atau nonaktif');
    const reference = `WO-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomUUID().slice(0, 6).toUpperCase()}`;
    return ProductionWorkOrder.create({ id: randomUUID(), reference, recipeId: recipe.id, recipeVersion: recipe.version, recipeSnapshot: recipe.toJSON(), locationId: location.id, targetQuantity: input.targetQuantity, scheduledAt: input.scheduledAt, operatorId: input.operatorId ?? null, notes: input.notes?.trim() || null, createdBy: actorId });
  },

  async startWorkOrder(workOrderId) {
    const order = await ProductionWorkOrder.findByPk(workOrderId);
    if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
    if (order.status !== 'scheduled') throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Hanya perintah kerja terjadwal yang dapat dimulai');
    await order.update({ status: 'in_progress', startedAt: new Date() });
    return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes });
  },

  async cancelWorkOrder(workOrderId) {
    const order = await ProductionWorkOrder.findByPk(workOrderId);
    if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
    if (!['scheduled', 'in_progress'].includes(order.status)) throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Perintah kerja ini tidak dapat dibatalkan');
    await order.update({ status: 'cancelled' });
    return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes });
  },

  async completeWorkOrder(workOrderId, input, actorId, branchIds = null) {
    return sequelize.transaction(async (transaction) => {
      const order = await ProductionWorkOrder.findByPk(workOrderId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!order) throw new AppError(404, 'PRODUCTION_WORK_ORDER_NOT_FOUND', 'Perintah kerja tidak ditemukan');
      if (order.status !== 'in_progress') throw new AppError(409, 'PRODUCTION_WORK_ORDER_STATE', 'Mulai perintah kerja sebelum mencatat hasil');
      if (!order.recipeSnapshot || Number(order.recipeSnapshot.version) !== Number(order.recipeVersion)) throw new AppError(409, 'PRODUCTION_RECIPE_SNAPSHOT_MISSING', 'Snapshot resep perintah kerja tidak tersedia');
      const requiredStageCount = order.recipeSnapshot.steps?.length ?? 0;
      if (requiredStageCount) {
        const inspections = await ProductionStageInspection.findAll({ where: { workOrderId: order.id }, transaction });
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
      await order.update({ status: 'completed', completedAt: new Date(), productionRunId: run.id }, { transaction });
      return ProductionWorkOrder.findByPk(order.id, { include: workOrderIncludes, transaction });
    });
  },

  async productivitySummary() {
    const rows = await ProductionRun.findAll({
      where: { completedAt: { [Op.gte]: new Date(Date.now() - 30 * 86400000) } }, include: runIncludes,
      order: [['completedAt', 'DESC']], limit: 1000
    });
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
    return sequelize.transaction(async (transaction) => {
      const run = await ProductionRun.findByPk(runId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!run) throw new AppError(404, 'PRODUCTION_RUN_NOT_FOUND', 'Batch produksi tidak ditemukan');
      if (run.qcStatus !== 'pending') throw new AppError(409, 'PRODUCTION_QC_ALREADY_DECIDED', 'QC batch ini sudah diputuskan');
      if (input.status === 'passed') {
        const quarantineLot = await InventoryLot.findByPk(run.outputLotId, { transaction });
        if (!quarantineLot) throw new AppError(409, 'PRODUCTION_OUTPUT_LOT_NOT_FOUND', 'Lot hasil produksi tidak ditemukan');
        const lines = [{ itemType: 'product', itemId: run.productId, quantity: run.quantity }];
        for (const byproduct of run.byproducts ?? []) {
          if (!byproduct.lotId) continue;
          const lot = await InventoryLot.findByPk(byproduct.lotId, { transaction });
          if (lot) lines.push({ itemType: 'product', itemId: byproduct.productId, quantity: byproduct.quantity });
        }
        await inventoryService.transfer({
          fromLocationId: quarantineLot.locationId, toLocationId: run.locationId,
          reference: `QC-${run.reference}`, notes: `QC lulus untuk batch ${run.reference}`, allowQuarantine: true,
          lines
        }, actorId, transaction, branchIds);
      }
      await run.update({ qcStatus: input.status, qcNote: input.note?.trim() || null, qcBy: actorId, qcAt: new Date() }, { transaction });
      return ProductionRun.findByPk(run.id, { include: runIncludes, transaction });
    });
  }
};
