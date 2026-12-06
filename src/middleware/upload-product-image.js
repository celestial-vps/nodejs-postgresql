import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import multer from 'multer';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const uploadTempDirectory = join(config.uploadsDir, '.tmp');
const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

const storage = multer.diskStorage({
  destination(request, file, callback) {
    mkdir(uploadTempDirectory, { recursive: true })
      .then(() => callback(null, uploadTempDirectory), callback);
  },
  filename(request, file, callback) {
    callback(null, `${randomUUID()}.upload`);
  }
});

export const uploadProductImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new AppError(400, 'INVALID_IMAGE_TYPE', 'Image must be JPEG, PNG, or WebP'));
      return;
    }
    callback(null, true);
  }
}).single('image');
