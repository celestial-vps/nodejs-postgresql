import { Router } from 'express';
import Joi from 'joi';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { cancelCarrierShipment, createCarrierShipment, createShippingZone, listShippingZones, quoteCarrierRates, quoteShipping, trackCarrierShipment, updateShippingZone } from '../controllers/store-shipping-controller.js';

const carrierQuote = Joi.object({
  postalCode: Joi.string().trim().pattern(/^\d{5,10}$/).required(),
  couriers: Joi.string().trim().max(200),
  items: Joi.array().items(Joi.object({ name: Joi.string().trim().max(160).required(), description: Joi.string().trim().max(500).allow(''), value: Joi.number().min(0).required(), quantity: Joi.number().integer().min(1).max(10000).required(), weightGrams: Joi.number().min(1).required(), length: Joi.number().min(1), width: Joi.number().min(1), height: Joi.number().min(1) })).min(1).max(100).required()
});
const shipmentCreate = Joi.object({ localShipmentId: Joi.string().guid({ version: ['uuidv4','uuidv5'] }).required(), payload: Joi.object().unknown(true).required() });
const carrierId = Joi.object({ trackingId: Joi.string().trim().max(160), shipmentId: Joi.string().trim().max(160) }).or('trackingId', 'shipmentId');

const router = Router();
router.use(authenticate);
router.post('/carriers/quote', authorize('admin'), validate(carrierQuote), quoteCarrierRates);
router.post('/carriers/shipments', authorize('admin'), validate(shipmentCreate), createCarrierShipment);
router.get('/carriers/shipments/:trackingId', authorize('admin'), validate(carrierId, 'params'), trackCarrierShipment);
router.post('/carriers/shipments/:shipmentId/cancel', authorize('admin'), cancelCarrierShipment);
router.post('/quote', authorize('customer'), validate(requestSchemas.shippingQuote), quoteShipping);
router.get('/zones', authorize('admin'), listShippingZones);
router.post('/zones', authorize('admin'), validate(requestSchemas.shippingZoneCreate), createShippingZone);
router.put('/zones/:id', authorize('admin'), validateUuidParam, validate(requestSchemas.shippingZoneCreate), updateShippingZone);
export default router;
