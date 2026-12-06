import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import multer from 'multer';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const stagingDirectory = join(config.hrDocumentsDir, '.staging');
const acceptedMimeTypes = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

const storage = multer.diskStorage({
  destination(_request, _file, callback) {
    mkdir(stagingDirectory, { recursive: true })
      .then(() => callback(null, stagingDirectory), callback);
  },
  filename(_request, _file, callback) {
    callback(null, `${randomUUID()}.upload`);
  }
});

export const uploadHrisDocument = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 6 },
  fileFilter(_request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new AppError(400, 'INVALID_HR_DOCUMENT_TYPE', 'Dokumen HR harus PDF, JPEG, PNG, atau WebP'));
      return;
    }
    callback(null, true);
  }
}).single('file');
