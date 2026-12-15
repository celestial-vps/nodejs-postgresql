import multer from 'multer';
import { AppError } from '../utils/errors.js';

const acceptedMimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

export const uploadSupportTicketAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 },
  fileFilter(_request, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      callback(new AppError(400, 'INVALID_SUPPORT_ATTACHMENT_TYPE', 'Lampiran harus PDF, JPEG, PNG, atau WebP'));
      return;
    }
    callback(null, true);
  }
}).single('file');
