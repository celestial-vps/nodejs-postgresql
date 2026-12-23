import multer from 'multer';
import { AppError } from '../utils/errors.js';

const accepted = new Set(['application/pdf','image/jpeg','image/png','image/webp']);
export const uploadSupplierInvoice = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter(_request,file,callback) {
    if (!accepted.has(file.mimetype)) return callback(new AppError(400,'INVALID_INVOICE_DOCUMENT','Dokumen tagihan harus PDF, JPEG, PNG, atau WebP'));
    callback(null,true);
  }
}).single('document');
