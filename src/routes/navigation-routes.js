import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validateUuidParam } from '../middleware/validate.js';
import { getMyNavigationMenus, getNavigationCatalog, saveRoleNavigationMenus } from '../controllers/navigation-controller.js';

const router = Router();
router.get('/me', authenticate, getMyNavigationMenus);
router.get('/catalog', authenticate, authorize('admin'), getNavigationCatalog);
router.put('/roles/:roleId', authenticate, authorize('admin'), validateUuidParam, saveRoleNavigationMenus);

export default router;
