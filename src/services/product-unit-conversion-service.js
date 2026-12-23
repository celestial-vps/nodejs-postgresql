import { AppError } from '../utils/errors.js';
import { ProductUnitConversionDataRepository } from '../repositories/product-unit-conversion-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ProductUnitConversionDataRepository();

export function createProductUnitConversionService({
  productModel = ProductUnitConversionDataRepository.models.Product,
  conversionModel = ProductUnitConversionDataRepository.models.ProductUnitConversion
} = {}) {
  async function requireProduct(productId) {
    const product = await dataRepository.requireProductProductFindByPk(productModel, productId);
    if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    return product;
  }

  return {
    async list(productId) {
      await requireProduct(productId);
      return dataRepository.listProductUnitConversionFindAll(conversionModel, productId);
    },

    async create(productId, input) {
      const product = await requireProduct(productId);
      const unitName = input.unitName.trim();
      if (unitName.toLocaleLowerCase() === String(product.unit).trim().toLocaleLowerCase()) {
        throw new AppError(400, 'BASE_UNIT_CONVERSION_DUPLICATE', 'Nama unit konversi harus berbeda dari unit dasar produk');
      }
      try {
        return await dataRepository.createProductUnitConversionCreate(conversionModel, productId, unitName, input);
      } catch (error) {
        if (dataRepository.createCondition(error)) {
          throw new AppError(409, 'UNIT_CONVERSION_EXISTS', 'Unit konversi tersebut sudah terdaftar untuk produk ini');
        }
        throw error;
      }
    },

    async deactivate(productId, conversionId) {
      const conversion = await dataRepository.deactivateProductUnitConversionFindOne(conversionModel, conversionId, productId);
      if (!conversion) throw new AppError(404, 'UNIT_CONVERSION_NOT_FOUND', 'Konversi unit tidak ditemukan');
      await records.destroy(conversion);
    },

    async listForProductIds(productIds) {
      if (!productIds.length) return new Map();
      const productRows = await dataRepository.listForProductIdsProductFindAll(productModel, productIds);
      const rows = await dataRepository.listForProductIdsProductUnitConversionFindAll(conversionModel, productIds);
      const result = new Map(productIds.map((id) => [String(id), []]));
      for (const row of rows) result.get(String(row.productId))?.push(row.get({ plain: true }));

      const baseCodes = [...new Set(productRows.map((product) => String(product.unit).trim().toLowerCase()))];
      if (!baseCodes.length) return result;
      const baseUnits = await dataRepository.listForProductIdsUnitOfMeasureFindAll(baseCodes);
      if (!baseUnits.length) return result;
      const baseUnitIds = baseUnits.map((unit) => unit.id);
      const masterRows = await dataRepository.listForProductIdsUnitConversionFindAll(baseUnitIds);
      if (!masterRows.length) return result;
      const relatedUnitIds = [...new Set(masterRows.flatMap((row) => [row.fromUnitId, row.toUnitId]))];
      const relatedUnits = await dataRepository.listForProductIdsUnitOfMeasureFindAll2(relatedUnitIds);
      const unitsById = new Map(relatedUnits.map((unit) => [String(unit.id), unit]));
      const baseUnitByCode = new Map(baseUnits.map((unit) => [String(unit.code).toLowerCase(), unit]));
      const productsById = new Map(productRows.map((product) => [String(product.id), product]));

      for (const [productId, product] of productsById) {
        const baseUnit = baseUnitByCode.get(String(product.unit).trim().toLowerCase());
        if (!baseUnit) continue;
        const available = result.get(productId) ?? [];
        for (const conversion of masterRows) {
          if (String(conversion.toUnitId) !== String(baseUnit.id)) continue;
          const factor = Number(conversion.factor);
          const alternateUnit = unitsById.get(String(conversion.fromUnitId));
          if (!alternateUnit || !Number.isSafeInteger(factor) || factor < 2) continue;
          if (available.some((item) =>
            String(item.unitName).trim().toLowerCase() === alternateUnit.name.trim().toLowerCase()
          )) continue;
          available.push({ id: conversion.id, productId, unitName: alternateUnit.name, baseQuantity: factor, active: true });
        }
        available.sort((left, right) => left.unitName.localeCompare(right.unitName));
        result.set(productId, available);
      }
      return result;
    }
  };
}

export const productUnitConversionService = createProductUnitConversionService();
