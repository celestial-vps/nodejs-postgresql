import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { createShippingZone, listShippingZones, quoteShipping, updateShippingZone } from '../controllers/store-shipping-controller.js';

const router = Router();
router.use(authenticate);
router.post('/quote', authorize('customer'), validate(requestSchemas.shippingQuote), quoteShipping);
router.get('/zones', authorize('admin'), listShippingZones);
router.post('/zones', authorize('admin'), validate(requestSchemas.shippingZoneCreate), createShippingZone);
router.put('/zones/:id', authorize('admin'), validateUuidParam, validate(requestSchemas.shippingZoneCreate), updateShippingZone);
export default router;
