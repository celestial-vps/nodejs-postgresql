import { UniqueConstraintError, ValidationError as SequelizeValidationError } from 'sequelize';
import multer from 'multer';
import { logger } from '../config/logger.js';
import { writeErrorLog } from '../utils/error-logger.js';

export async function errorHandler(error, request, response, next) {
  if (response.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ message: 'Request body contains invalid JSON', code: 'INVALID_JSON' });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ message: 'Request body exceeds the allowed size', code: 'PAYLOAD_TOO_LARGE' });
  }
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    const isHrisDocument = request.path.startsWith('/api/v1/hris/documents');
    return response.status(tooLarge ? 413 : 400).json({
      message: tooLarge
        ? (isHrisDocument ? 'Dokumen HR maksimum berukuran 10 MB' : 'Image must be 5 MB or smaller')
        : (isHrisDocument ? 'Upload harus berisi satu file pada field file' : 'Upload must contain one image in the image field'),
      code: tooLarge ? (isHrisDocument ? 'HR_DOCUMENT_TOO_LARGE' : 'IMAGE_TOO_LARGE') : 'INVALID_UPLOAD'
    });
  }
  if (error.isJoi) {
    return response.status(400).json({
      message: error.details.map((detail) => `${detail.path.join('.')}: ${detail.message}`).join('; '),
      code: 'VALIDATION_ERROR'
    });
  }
  if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
    return response.status(401).json({ message: 'Invalid or expired access token', code: 'UNAUTHORIZED' });
  }
  if (error instanceof UniqueConstraintError) {
    return response.status(409).json({ message: 'A record with the supplied unique value already exists', code: 'CONFLICT' });
  }
  if (error instanceof SequelizeValidationError) {
    return response.status(400).json({ message: error.message, code: 'VALIDATION_ERROR' });
  }
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) {
    logger.error({ err: error, method: request.method, path: request.path }, 'request failed');
    try {
      await writeErrorLog(error, request);
    } catch (logError) {
      logger.error({ err: logError, method: request.method, path: request.path }, 'failed to write error log');
    }
  }
  return response.status(status).json({
    message: status >= 500 ? 'An unexpected error occurred' : error.message,
    code: error.code ?? 'INTERNAL_ERROR'
  });
}
