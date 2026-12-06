import { Router } from 'express';
import {
  createProductCategory,
  deactivateProductCategory,
  listProductCategories,
  updateProductCategory
} from '../controllers/product-category-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', validateQuery(requestSchemas.productCategoryList), listProductCategories);
router.post('/q', validate(requestSchemas.productCategoryList), listProductCategories);
router.post('/', validate(requestSchemas.productCategoryCreate), createProductCategory);
router.patch('/:id', validateUuidParam, validate(requestSchemas.productCategoryUpdate), updateProductCategory);
router.delete('/:id', validateUuidParam, deactivateProductCategory);

export default router;
