import { Router } from 'express';
import {
  createLoss, createPurchase, listLosses, listPurchases
} from '../controllers/erp-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { requestSchemas as schemas } from '../dto/request-schemas.js';
import productCategoryRoutes from './product-category-routes.js';

const router = Router();

const adminBranchScope = [authenticate, authorize('admin'), attachBranchScope];
router.use('/product-categories', productCategoryRoutes);
router.get('/purchases', ...adminBranchScope, validateQuery(schemas.resourceList), listPurchases);
router.post('/purchases/q', ...adminBranchScope, validate(schemas.resourceList), listPurchases);
router.post('/purchases', ...adminBranchScope, validate(schemas.purchaseCreate), createPurchase);
router.get('/inventory-losses', ...adminBranchScope, validateQuery(schemas.resourceList), listLosses);
router.post('/inventory-losses/q', ...adminBranchScope, validate(schemas.resourceList), listLosses);
router.post('/inventory-losses', ...adminBranchScope, validate(schemas.inventoryLossCreate), createLoss);

export default router;
