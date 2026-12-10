import { Router } from 'express';
import {
  createLoss, createPurchase, listLosses, listPurchases
} from '../controllers/erp-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';
import productCategoryRoutes from './product-category-routes.js';

const router = Router();

router.use(authenticate, authorize('admin'), attachBranchScope);
router.use('/product-categories', productCategoryRoutes);
router.get('/purchases', validateQuery(schemas.resourceList), listPurchases);
router.post('/purchases/q', validate(schemas.resourceList), listPurchases);
router.post('/purchases', validate(schemas.purchaseCreate), createPurchase);
router.get('/inventory-losses', validateQuery(schemas.resourceList), listLosses);
router.post('/inventory-losses/q', validate(schemas.resourceList), listLosses);
router.post('/inventory-losses', validate(schemas.inventoryLossCreate), createLoss);

export default router;
