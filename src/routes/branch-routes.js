import { Router } from 'express';
import { closeDailyOperations, create, dailyClosePreview, dashboard, exportDashboardCsv, exportDashboardPrintView, list, listAccessible, update } from '../controllers/branch-controller.js';
import { attachBranchScope, authenticate, authorize, authorizeBranchAction, authorizePermission, requireUnscopedAccess } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, attachBranchScope);
router.get('/dashboard/export.csv', authorizePermission('branch.dashboard.view'), validateQuery(requestSchemas.branchDashboardQuery), authorizeBranchAction('export'), exportDashboardCsv);
router.get('/dashboard/print', authorizePermission('branch.dashboard.view'), validateQuery(requestSchemas.branchDashboardQuery), authorizeBranchAction('export'), exportDashboardPrintView);
router.get('/dashboard', authorizePermission('branch.dashboard.view'), validateQuery(requestSchemas.branchDashboardQuery), authorizeBranchAction('view'), dashboard);
router.get('/:id/daily-close', authorizePermission('branch.dashboard.view'), validateUuidParam, validateQuery(requestSchemas.branchDailyCloseQuery), authorizeBranchAction('view', { resolveBranchIds: (request) => [request.params.id] }), dailyClosePreview);
router.post('/:id/daily-close', authorizePermission('branch.daily-close.close'), validateUuidParam, validate(requestSchemas.branchDailyClose), authorizeBranchAction('change', { resolveBranchIds: (request) => [request.params.id] }), closeDailyOperations);
router.get('/accessible', authorizeBranchAction('view'), listAccessible);
router.use(authorize('admin'));
router.get('/', list);
router.post('/', requireUnscopedAccess, validate(requestSchemas.branchCreate), create);
router.patch('/:id', validateUuidParam, validate(requestSchemas.branchUpdate), update);

export default router;
