import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ProductRepository } from '../repositories/product-repository.js';
import { sequelize } from '../config/database.js';
import { productCreateMapper } from '../mappers/product-mapper.js';
import { getVerifiedImageExtension } from '../utils/image-validation.js';
import { AppError } from '../utils/errors.js';
import { inventoryService as defaultInventoryService } from './inventory-service.js';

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
  db = sequelize,
  inventory = defaultInventoryService
} = {}) {
  async function validateReferences(input, existingProduct) {
    const values = { ...input };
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
    async listProducts(query, canSeeInactive = false) {
      const { count, rows } = await productRepository.findPage({
        ...query,
        activeOnly: !canSeeInactive
      });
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
      return { data, pagination: { page: query.page, limit: query.limit, total: count } };
    },

    async getProduct(id, canSeeInactive = false) {
      const product = await productRepository.findById(id);
      if (!product || (!product.active && !canSeeInactive)) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }
      return product;
    },

    async createProduct(input, actorId = null) {
      const values = productCreateMapper(await validateReferences(input));
      const initialStock = Number(values.stock ?? 0);
      if (initialStock <= 0) return productRepository.create(values);
      return db.transaction(async (transaction) => {
        const product = await productRepository.create({ ...values, stock: 0 }, transaction);
        await inventory.receive({
          notes: 'Initial product stock',
          lines: [{
            itemType: 'product', itemId: product.id, quantity: initialStock,
            unitCost: values.costPrice
          }]
        }, actorId, transaction);
        return productRepository.findById(product.id, transaction);
      });
    },

    async updateProduct(id, input) {
      const hasReferences = Object.hasOwn(input, 'categoryId') || Object.hasOwn(input, 'vendorId');
      const existingProduct = hasReferences ? await productRepository.findById(id) : null;
      if (hasReferences && !existingProduct) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      const updated = await productRepository.update(
        id,
        productCreateMapper(await validateReferences(input, existingProduct))
      );
      if (!updated) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      return updated;
    },

    async changeProductStock(id, adjustment, actorId = null) {
      const existing = await productRepository.findById(id);
      if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      await inventory.adjustAtDefault({
        itemType: 'product', itemId: id, adjustment, reason: 'Legacy product stock adjustment'
      }, actorId);
      return productRepository.findById(id);
    },

    async replaceProductImage(id, file) {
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
        const updated = await productRepository.update(id, {
          imageUrl: `/uploads/products/${filename}`
        });
        if (!updated) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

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
export const getProduct = (...args) => productService.getProduct(...args);
export const createProduct = (...args) => productService.createProduct(...args);
export const updateProduct = (...args) => productService.updateProduct(...args);
export const changeProductStock = (...args) => productService.changeProductStock(...args);
export const replaceProductImage = (...args) => productService.replaceProductImage(...args);
