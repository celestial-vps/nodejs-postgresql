import { Router } from 'express';
import { changeStock, create, deactivate, get, list, update, uploadImage } from '../controllers/product-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { uploadProductImage } from '../middleware/upload-product-image.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate);
router.param('id', validateUuidParam);
router.get('/', validateQuery(requestSchemas.productList), list);
router.get('/:id', get);
router.post('/', authorize('admin'), validate(requestSchemas.productCreate), create);
router.patch('/:id', authorize('admin'), validate(requestSchemas.productUpdate), update);
router.post('/:id/image', authorize('admin'), uploadProductImage, uploadImage);
router.delete('/:id', authorize('admin'), deactivate);
router.patch('/:id/stock', authorize('admin'), validate(requestSchemas.stockAdjustment), changeStock);

export default router;
