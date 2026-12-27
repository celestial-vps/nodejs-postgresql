import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ProductRepository } from '../repositories/product-repository.js';
import { productCreateMapper } from '../mappers/product-mapper.js';
import { getVerifiedImageExtension } from '../utils/image-validation.js';
import { AppError } from '../utils/errors.js';
import { invalidatePublicProductListCache } from './product-list-cache.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';
import { productUnitConversionService } from './product-unit-conversion-service.js';
import { ProductSqlRepository } from '../repositories/product-sql-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { ProductDataRepository } from '../repositories/product-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new ProductDataRepository();

const products = new ProductRepository();

async function removeFile(filePath, context) {
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn({ err: error, ...context }, 'product image cleanup failed');
  }
}

function existingImagePath(imageUrl, uploadsDir) {
  const prefix = '/uploads/products/';
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith(prefix)) return null;
  const filename = imageUrl.slice(prefix.length);
  if (!/^[\da-f-]{36}\.(?:jpg|png|webp)$/.test(filename) || basename(filename) !== filename) return null;
  const directory = join(uploadsDir, 'products');
  const filePath = resolve(directory, filename);
  return dirname(filePath) === resolve(directory) ? filePath : null;
}

export function createProductService({
  productRepository = products,
  uploadsDir = config.uploadsDir,
  db,
  inventory = defaultInventoryService,
  barcodeAliasModel = ProductDataRepository.models.ProductBarcodeAlias,
  variantModel = productRepository === products ? ProductDataRepository.models.ProductVariant : null
} = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new ProductSqlRepository(db);
  async function syncProductVariant(variantProductId, values, transaction) {
    if (!variantModel) return;
    const existing = await variantModel.findOne({ where: { variantProductId }, transaction });
    if (!values.parentProductId) {
      if (existing) await records.destroy(existing, { transaction });
      return;
    }
    const variantValues = {
      productId: values.parentProductId,
      variantProductId,
      attributes: values.variantAttributes ?? {}
    };
    if (existing) await records.update(existing, variantValues, { transaction });
    else await variantModel.create({ id: randomUUID(), ...variantValues }, { transaction });
  }

  async function validateReferences(input, existingProduct) {
    const values = { ...input };
    const parentProductId = Object.hasOwn(values, 'parentProductId')
      ? values.parentProductId
      : existingProduct?.parentProductId ?? null;
    const variantAttributes = Object.hasOwn(values, 'variantAttributes')
      ? values.variantAttributes
      : existingProduct?.variantAttributes ?? {};
    if (parentProductId === null && Object.keys(variantAttributes).length) {
      if (Object.hasOwn(values, 'parentProductId') && values.parentProductId === null) {
        values.variantAttributes = {};
      } else {
        throw new AppError(400, 'PRODUCT_VARIANT_PARENT_REQUIRED', 'Atribut varian memerlukan produk induk');
      }
    }
    if (Object.hasOwn(values, 'parentProductId') && values.parentProductId !== null) {
      if (existingProduct?.id === values.parentProductId) {
        throw new AppError(400, 'INVALID_PRODUCT_VARIANT_PARENT', 'Produk tidak dapat menjadi variannya sendiri');
      }
      if (existingProduct && await productRepository.hasVariants(existingProduct.id)) {
        throw new AppError(409, 'PRODUCT_HAS_VARIANTS', 'Produk induk yang memiliki varian tidak dapat menjadi varian lain');
      }
      const parent = await productRepository.findById(values.parentProductId);
      if (!parent?.active || parent.parentProductId) {
        throw new AppError(400, 'INVALID_PRODUCT_VARIANT_PARENT', 'Induk varian harus produk aktif tingkat atas');
      }
    }
    if (Object.hasOwn(values, 'categoryId')) {
      if (values.categoryId === null) {
        values.category = typeof values.category === 'string' && values.category.trim()
          ? values.category.trim()
          : 'Umum';
      } else {
        const category = await productRepository.findActiveCategory(values.categoryId);
        if (!category && existingProduct?.categoryId !== values.categoryId) {
          throw new AppError(400, 'INVALID_PRODUCT_CATEGORY', 'Product category does not exist or is inactive');
        }
        if (category) values.category = category.name;
      }
    }
    if (Object.hasOwn(values, 'vendorId') && values.vendorId !== null) {
      const vendor = await productRepository.findActiveVendor(values.vendorId);
      if (!vendor && existingProduct?.vendorId !== values.vendorId) {
        throw new AppError(400, 'INVALID_PRODUCT_VENDOR', 'Product vendor does not exist or is inactive');
      }
    }
    return values;
  }

  return {
    async previewProductImport(skus) {
      const existing = await productRepository.findBySkus([...new Set(skus)]);
      return {
        existingSkus: existing.map((product) => ({
          id: product.id,
          sku: product.sku
        }))
      };
    },

    async listProducts(query, canSeeInactive = false) {
      const result = await productRepository.findPage({
        ...query,
        activeOnly: !canSeeInactive
      });
      const { rows } = result;
      let data = rows;
      if (query.warehouseId) {
        const availability = await inventory.getPosAvailability(
          query.warehouseId,
          rows.map((product) => product.id)
        );
        data = rows.map((product) => ({
          ...product.get({ plain: true }),
          stock: availability.get(product.id) ?? 0
        }));
      }
      const conversionsByProduct = await productUnitConversionService.listForProductIds(data.map((product) => product.id));
      data = data.map((product) => {
        const row = product.get ? product.get({ plain: true }) : product;
        return { ...row, unitConversions: conversionsByProduct.get(String(row.id)) ?? [] };
      });
      if (query.cursorMode) {
        return {
          data,
          pagination: {
            page: 1,
            limit: query.limit,
            hasMore: result.hasMore,
            nextCursor: result.nextCursor
          }
        };
      }
      return { data, pagination: { page: query.page, limit: query.limit, total: result.count } };
    },

    async listProductDataQuality({ page = 1, limit = 20 }) {
      const where = dataRepository.listProductDataQualityCondition();
      const result = await dataRepository.listProductDataQualityProductFindAndCountAll(where, limit, page);
      return {
        data: result.rows.map((product) => {
          const row = product.get({ plain: true });
          return {
            id: row.id, name: row.name, sku: row.sku, category: row.category,
            description: row.description, imageUrl: row.imageUrl, unit: row.unit,
            missingFields: [
              ...(!row.imageUrl ? ['image'] : []),
              ...(!row.category?.trim() ? ['category'] : []),
              ...(!row.description?.trim() ? ['description'] : []),
              ...(!row.unit?.trim() ? ['unit'] : [])
            ]
          };
        }),
        pagination: { page, limit, total: result.count, totalPages: Math.ceil(result.count / limit) }
      };
    },

    /** Exact scan lookup by barcode, barcode alias, or SKU, limited to active sellable products. */
    async lookupProductByCode(code) {
      const match = await productRepository.findActiveIdByCode(code);
      if (!match) throw new AppError(404, 'PRODUCT_CODE_NOT_FOUND', 'Barcode tidak ditemukan pada katalog aktif.');
      if (!match.sellable) {
        throw new AppError(409, 'PRODUCT_HAS_VARIANTS', 'Barcode ini milik produk induk yang memiliki varian. Pilih varian di katalog atau pindai barcode varian.');
      }
      return this.getProduct(match.id);
    },

    async getProduct(id, canSeeInactive = false) {
      const product = await productRepository.findById(id);
      if (!product || (!product.active && !canSeeInactive)) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }
      const conversionsByProduct = await productUnitConversionService.listForProductIds([product.id]);
      product.setDataValue('unitConversions', conversionsByProduct.get(String(product.id)) ?? []);
      return product;
    },

    async listProductBarcodeAliases(productId) {
      const product = await productRepository.findById(productId);
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      return dataRepository.listProductBarcodeAliasesProductBarcodeAliasFindAll(barcodeAliasModel, productId);
    },

    async createProductBarcodeAlias(productId, input, actorId = null) {
      const product = await productRepository.findById(productId);
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      if (product.barcode === input.barcode) {
        throw new AppError(409, 'DUPLICATE_PRODUCT_BARCODE', 'Barcode ini sudah menjadi barcode utama produk');
      }
      const primaryBarcode = await productRepository.findByPrimaryBarcode(input.barcode);
      const existingAlias = await dataRepository.createProductBarcodeAliasProductBarcodeAliasFindOne(barcodeAliasModel, input);
      if (primaryBarcode || existingAlias) {
        throw new AppError(409, 'DUPLICATE_PRODUCT_BARCODE', 'Barcode sudah digunakan oleh produk lain');
      }
      try {
        return await dataRepository.createProductBarcodeAliasProductBarcodeAliasCreate(barcodeAliasModel, productId, input, actorId);
      } catch (error) {
        if (dataRepository.createProductBarcodeAliasCondition(error)) {
          throw new AppError(409, 'DUPLICATE_PRODUCT_BARCODE', 'Barcode sudah digunakan oleh produk lain');
        }
        throw error;
      }
    },

    async deactivateProductBarcodeAlias(productId, aliasId) {
      const alias = await dataRepository.deactivateProductBarcodeAliasProductBarcodeAliasFindOne(barcodeAliasModel, aliasId, productId);
      if (!alias) throw new AppError(404, 'PRODUCT_BARCODE_ALIAS_NOT_FOUND', 'Barcode alias not found');
      await records.update(alias, { active: false });
    },

    async createProduct(input, actorId = null) {
      const values = productCreateMapper(await validateReferences(input));
      const [matchingSkus, primaryBarcode, barcodeAlias] = await Promise.all([
        productRepository.findBySkus([values.sku]),
        values.barcode ? productRepository.findByPrimaryBarcode(values.barcode) : null,
        values.barcode
          ? dataRepository.createProductProductBarcodeAliasFindOne(barcodeAliasModel, values)
          : null
      ]);
      if (matchingSkus.length) {
        throw new AppError(409, 'DUPLICATE_PRODUCT_SKU', 'SKU sudah digunakan oleh produk lain');
      }
      if (primaryBarcode || barcodeAlias) {
        throw new AppError(409, 'DUPLICATE_PRODUCT_BARCODE', 'Barcode sudah digunakan oleh produk lain');
      }
      const initialStock = Number(values.stock ?? 0);
      try {
        const product = variantModel
          ? await transactionManager.run(async (transaction) => {
              const created = await productRepository.create({ ...values, ...(initialStock > 0 ? { stock: 0 } : {}) }, transaction);
              await syncProductVariant(created.id, values, transaction);
              if (initialStock > 0) {
                await inventory.receive({
                  notes: 'Initial product stock',
                  lines: [{
                    itemType: 'product', itemId: created.id, quantity: initialStock,
                    unitCost: values.costPrice
                  }]
                }, actorId, transaction);
              }
              return productRepository.findById(created.id, transaction);
            })
          : initialStock <= 0
            ? await productRepository.create(values)
            : await transactionManager.run(async (transaction) => {
                const created = await productRepository.create({ ...values, stock: 0 }, transaction);
                await inventory.receive({
                  notes: 'Initial product stock',
                  lines: [{
                    itemType: 'product', itemId: created.id, quantity: initialStock,
                    unitCost: values.costPrice
                  }]
                }, actorId, transaction);
                return productRepository.findById(created.id, transaction);
              });
        await invalidatePublicProductListCache();
        return product;
      } catch (error) {
        if (dataRepository.createProductCondition(error)) {
          throw new AppError(409, 'DUPLICATE_PRODUCT_VARIANT', 'Varian dengan atribut yang sama sudah tersedia');
        }
        throw error;
      }
    },

    async updateProduct(id, input, actorId = null) {
      const hasReferences = Object.hasOwn(input, 'categoryId') || Object.hasOwn(input, 'vendorId') ||
        Object.hasOwn(input, 'parentProductId') || Object.hasOwn(input, 'variantAttributes');
      const existingProduct = hasReferences ? await productRepository.findById(id) : null;
      if (hasReferences && !existingProduct) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      try {
        const updated = await transactionManager.run(async (transaction) => {
          await sqlRepository.updateProduct({ actor: actorId ?? '' }, transaction);
          const values = productCreateMapper(await validateReferences(input, existingProduct));
          const result = await productRepository.update(id, values, transaction);
          if (hasReferences) await syncProductVariant(id, values, transaction);
          return result;
        });
        if (!updated) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
        await invalidatePublicProductListCache();
        return updated;
      } catch (error) {
        if (dataRepository.updateProductCondition(error)) {
          throw new AppError(409, 'DUPLICATE_PRODUCT_VARIANT', 'Varian dengan atribut yang sama sudah tersedia');
        }
        throw error;
      }
    },

    async changeProductStock(id, adjustment, actorId = null) {
      const existing = await productRepository.findById(id);
      if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      await inventory.adjustAtDefault({
        itemType: 'product', itemId: id, adjustment, reason: 'Legacy product stock adjustment'
      }, actorId);
      return productRepository.findById(id);
    },

    async replaceProductImage(id, file, actorId = null) {
      if (!file) throw new AppError(400, 'IMAGE_REQUIRED', 'Upload one image using the image field');
      let savedPath = file.path;
      try {
        const content = await readFile(file.path);
        const extension = getVerifiedImageExtension(content, file.mimetype);
        if (!extension) throw new AppError(400, 'INVALID_IMAGE_CONTENT', 'Uploaded file content is not a valid JPEG, PNG, or WebP image');

        const filename = `${randomUUID()}.${extension}`;
        const productDirectory = join(uploadsDir, 'products');
        await mkdir(productDirectory, { recursive: true });
        savedPath = join(productDirectory, filename);
        await rename(file.path, savedPath);

        const existing = await productRepository.findById(id);
        if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
        const updated = await transactionManager.run(async (transaction) => {
          await sqlRepository.replaceProductImage({ actor: actorId ?? '' }, transaction);
          return productRepository.update(id, { imageUrl: `/uploads/products/${filename}` }, transaction);
        });
        if (!updated) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
        await invalidatePublicProductListCache();

        const oldImagePath = existingImagePath(existing.imageUrl, uploadsDir);
        if (oldImagePath) await removeFile(oldImagePath, { productId: id });
        return updated;
      } catch (error) {
        await removeFile(savedPath, { productId: id });
        if (savedPath !== file.path) await removeFile(file.path, { productId: id });
        throw error;
      }
    }
  };
}

const productService = createProductService();
export const listProducts = (...args) => productService.listProducts(...args);
export const listProductDataQuality = (...args) => productService.listProductDataQuality(...args);
export const previewProductImport = (...args) => productService.previewProductImport(...args);
export const getProduct = (...args) => productService.getProduct(...args);
export const lookupProductByCode = (...args) => productService.lookupProductByCode(...args);
export const createProduct = (...args) => productService.createProduct(...args);
export const updateProduct = (...args) => productService.updateProduct(...args);
export const listProductBarcodeAliases = (...args) => productService.listProductBarcodeAliases(...args);
export const createProductBarcodeAlias = (...args) => productService.createProductBarcodeAlias(...args);
export const deactivateProductBarcodeAlias = (...args) => productService.deactivateProductBarcodeAlias(...args);
export const changeProductStock = (...args) => productService.changeProductStock(...args);
export const replaceProductImage = (...args) => productService.replaceProductImage(...args);
