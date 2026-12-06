import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getVerifiedImageExtension } from '../utils/image-validation.js';
import { AppError } from '../utils/errors.js';

async function removeFile(filePath, context) {
  if (!filePath) return;
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn({ err: error, ...context }, 'ERP image cleanup failed');
  }
}

export function createEntityImageService({ customerRepository, salesmanRepository, uploadsDir = config.uploadsDir }) {
  const directory = join(uploadsDir, 'erp');

  function managedPath(imageUrl) {
    const prefix = '/uploads/erp/';
    if (typeof imageUrl !== 'string' || !imageUrl.startsWith(prefix)) return null;
    const filename = imageUrl.slice(prefix.length);
    if (!/^[\da-f-]{36}\.(?:jpg|png|webp)$/.test(filename) || basename(filename) !== filename) return null;
    const filePath = resolve(directory, filename);
    return dirname(filePath) === resolve(directory) ? filePath : null;
  }

  async function replace(repository, id, file, resourceType) {
    if (!file) throw new AppError(400, 'IMAGE_REQUIRED', 'Upload one image using the image field');
    let savedPath = file.path;
    try {
      const content = await readFile(file.path);
      const extension = getVerifiedImageExtension(content, file.mimetype);
      if (!extension) {
        throw new AppError(400, 'INVALID_IMAGE_CONTENT', 'Uploaded file content is not a valid JPEG, PNG, or WebP image');
      }

      const record = await repository.findById(id);
      if (!record) throw new AppError(404, 'RESOURCE_NOT_FOUND', `${resourceType} record not found`);

      const filename = `${randomUUID()}.${extension}`;
      await mkdir(directory, { recursive: true });
      savedPath = join(directory, filename);
      await rename(file.path, savedPath);
      const updated = await repository.update(id, { imageUrl: `/uploads/erp/${filename}` });
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', `${resourceType} record not found`);

      await removeFile(managedPath(record.imageUrl), { id, resourceType });
      return updated;
    } catch (error) {
      await removeFile(savedPath, { id, resourceType });
      if (savedPath !== file.path) await removeFile(file.path, { id, resourceType });
      throw error;
    }
  }

  async function remove(repository, id, resourceType) {
    const record = await repository.findById(id);
    if (!record) throw new AppError(404, 'RESOURCE_NOT_FOUND', `${resourceType} record not found`);
    const updated = await repository.update(id, { imageUrl: null });
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', `${resourceType} record not found`);
    await removeFile(managedPath(record.imageUrl), { id, resourceType });
    return updated;
  }

  return {
    replaceCustomerImage: (id, file) => replace(customerRepository, id, file, 'Customer'),
    removeCustomerImage: (id) => remove(customerRepository, id, 'Customer'),
    replaceSalesmanImage: (id, file) => replace(salesmanRepository, id, file, 'Salesman'),
    removeSalesmanImage: (id) => remove(salesmanRepository, id, 'Salesman')
  };
}

