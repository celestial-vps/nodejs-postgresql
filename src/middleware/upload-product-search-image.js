import multer from 'multer';
import { AppError } from '../utils/errors.js';

const acceptedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const uploadProductSearchImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(_request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new AppError(400, 'INVALID_IMAGE_TYPE', 'Foto pencarian harus JPEG, PNG, atau WebP'));
      return;
    }
    callback(null, true);
  }
}).single('image');
