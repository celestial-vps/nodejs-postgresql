import { Router } from 'express';
import { validateQuery } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { apiKeyAuthenticate } from '../middleware/api-key-auth.js';
import { list } from '../controllers/product-controller.js';

const router = Router();
router.get('/products', apiKeyAuthenticate('products:read'), validateQuery(requestSchemas.productList), list);
export default router;
