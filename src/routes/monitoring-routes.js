import { Router } from 'express';
import {
  getOperationalStatus,
  listRecentErrors,
  sendOperationalAlertTest
} from '../controllers/monitoring-controller.js';
import {
  createDatabaseBackup,
  listDatabaseBackups,
  testDatabaseBackupRestore
} from '../controllers/database-backup-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/errors', listRecentErrors);
router.get('/status', getOperationalStatus);
router.post('/alerts/test', sendOperationalAlertTest);
router.get('/backups', listDatabaseBackups);
router.post('/backups', createDatabaseBackup);
router.post('/backups/restore-test', testDatabaseBackupRestore);

export default router;
