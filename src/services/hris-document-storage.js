import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

function detectedContentType(buffer) {
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function safeOriginalFileName(fileName) {
  const name = String(fileName ?? 'document')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255);
  return name || 'document';
}

export function createHrisDocumentStorage({
  directory = config.hrDocumentsDir,
  idGenerator = randomUUID
} = {}) {
  const resolveKey = (storageKey) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.document$/i.test(storageKey)) {
      throw new AppError(404, 'HR_DOCUMENT_FILE_NOT_FOUND', 'File dokumen tidak ditemukan');
    }
    return join(directory, storageKey);
  };

  return {
    async persistUpload(file) {
      const stagingPath = file?.path;
      if (!stagingPath) throw new AppError(400, 'HR_DOCUMENT_FILE_REQUIRED', 'Pilih file dokumen sebelum menyimpan');
      try {
        const content = await readFile(stagingPath);
        const contentType = detectedContentType(content);
        if (!contentType || contentType !== file.mimetype) {
          throw new AppError(400, 'INVALID_HR_DOCUMENT_CONTENT', 'Isi file tidak sesuai dengan tipe dokumen yang diizinkan');
        }
        const storageKey = `${idGenerator()}.document`;
        await mkdir(directory, { recursive: true });
        await rename(stagingPath, resolveKey(storageKey));
        return {
          storageKey,
          originalFileName: safeOriginalFileName(file.originalname),
          contentType,
          fileSize: file.size
        };
      } catch (error) {
        await rm(stagingPath, { force: true });
        throw error;
      }
    },

    resolvePath(storageKey) {
      return resolveKey(storageKey);
    },

    async remove(storageKey) {
      await rm(resolveKey(storageKey), { force: true });
    }
  };
}

export const hrisDocumentStorage = createHrisDocumentStorage();
