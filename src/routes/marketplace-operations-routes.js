import { Router, text } from 'express';
import Joi from 'joi';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { listMappings, listMarketplaceOrders, importMarketplaceCsv, previewMarketplaceCsv, saveMapping, syncStock, syncPrice, listMarketplaceSyncJobs, saveMarketplaceSyncJob, runMarketplaceOrderSync, publishMarketplaceListing, importMarketplacePayoutCsv, listMarketplacePayoutRows } from '../controllers/marketplace-operations-controller.js';

const router = Router();
const channel = Joi.string().valid('tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','google_merchant','whatsapp');
const orderChannel = Joi.string().valid('tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','whatsapp');
const storeKey = Joi.string().trim().min(1).max(120).default('default');
router.use(authenticate, authorize('admin'));
router.get('/mappings', validateQuery(Joi.object({ channel: channel.required(), storeKey })), listMappings);
router.put('/mappings', validate(Joi.object({
  channel: channel.required(), storeKey, productId: Joi.string().guid({ version: ['uuidv4','uuidv5'] }).required(),
  externalSku: Joi.string().trim().min(1).max(160).required(), externalVariantId: Joi.string().trim().max(160).allow('', null).default(null),
  priceMode: Joi.string().valid('product','markup','fixed').default('product'), priceValue: Joi.number().min(0).max(999999999).default(0),
  commissionPercent: Joi.number().min(0).max(99.9999).precision(4).default(0), safetyStock: Joi.number().min(0).max(999999999).precision(3).default(0), active: Joi.boolean().default(true)
})), saveMapping);
router.post('/listings/publish', validate(Joi.object({ channel: channel.valid('shopee','tiktok_shop','tokopedia','lazada').required(), storeKey,
  productId: Joi.string().guid({ version: ['uuidv4','uuidv5'] }).required(), externalSku: Joi.string().trim().min(1).max(160).required(),
  price: Joi.number().min(0).max(999999999), safetyStock: Joi.number().min(0).max(999999999).default(0), listingPayload: Joi.object().unknown(true).required() })), publishMarketplaceListing);
router.post('/sync/stock', validate(Joi.object({ channel: channel.required(), storeKey, productId: Joi.string().guid({ version: ['uuidv4','uuidv5'] }).required() })), syncStock);
router.post('/sync/price', validate(Joi.object({ channel: channel.required(), storeKey, productId: Joi.string().guid({ version: ['uuidv4','uuidv5'] }).required() })), syncPrice);
router.post('/orders/csv/preview', validateQuery(Joi.object({ channel: orderChannel.required(), storeKey })), text({ type: ['text/csv','application/csv'], limit: '5mb' }), previewMarketplaceCsv);
router.post('/orders/csv/import', validateQuery(Joi.object({ channel: orderChannel.required(), storeKey })), text({ type: ['text/csv','application/csv'], limit: '5mb' }), importMarketplaceCsv);
router.get('/orders', validateQuery(Joi.object({ channel: channel.optional(), storeKey: storeKey.optional(), limit: Joi.number().integer().min(1).max(500).default(100) })), listMarketplaceOrders);
router.get('/sync-jobs', listMarketplaceSyncJobs);
router.put('/sync-jobs', validate(Joi.object({ channel: orderChannel.required(), storeKey, enabled: Joi.boolean().default(true) })), saveMarketplaceSyncJob);
router.post('/sync/orders', validate(Joi.object({ channel: orderChannel.required(), storeKey, cursor: Joi.string().max(2000).allow(null).default(null) })), runMarketplaceOrderSync);
router.post('/payouts/csv/import', validateQuery(Joi.object({ channel: Joi.string().valid('tokopedia','shopee','tiktok_shop','lazada').required(), storeKey })), text({ type: ['text/csv','application/csv'], limit: '5mb' }), importMarketplacePayoutCsv);
router.get('/payouts', validateQuery(Joi.object({ channel: Joi.string().valid('tokopedia','shopee','tiktok_shop','lazada'), status: Joi.string().valid('matched','variance','unmatched'), limit: Joi.number().integer().min(1).max(500).default(100) })), listMarketplacePayoutRows);
export default router;
