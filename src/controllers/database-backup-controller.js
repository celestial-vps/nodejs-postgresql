import { asyncHandler } from '../utils/async-handler.js';
import { successResponse } from '../utils/api-response.js';
import { databaseBackupService } from '../services/database-backup-service.js';

export const listDatabaseBackups = asyncHandler(async (_request, response) => {
  response.json(successResponse(await databaseBackupService.getStatus()));
});

export const createDatabaseBackup = asyncHandler(async (_request, response) => {
  response.status(201).json(successResponse(await databaseBackupService.createBackup()));
});

export const testDatabaseBackupRestore = asyncHandler(async (_request, response) => {
  response.json(successResponse(await databaseBackupService.testRestore()));
});
