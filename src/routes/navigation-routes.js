import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { getMyNavigationMenus } from '../controllers/navigation-controller.js';

const router = Router();
router.get('/me', authenticate, getMyNavigationMenus);

export default router;
