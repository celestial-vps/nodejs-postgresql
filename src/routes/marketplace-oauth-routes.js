import { Router } from 'express';
import Joi from 'joi';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { beginMarketplaceAuthorization, completeMarketplaceAuthorization, disconnectMarketplace, listMarketplaceConnections } from '../controllers/marketplace-oauth-controller.js';

const router = Router();
const channel = Joi.string().valid('tokopedia', 'shopee', 'tiktok_shop', 'lazada');
const storeKey = Joi.string().trim().min(1).max(120).default('default');

// OAuth provider redirects are authenticated by one-time state, not a browser bearer token.
router.get('/oauth/:channel/callback', validateQuery(Joi.object({ state: Joi.string().max(200).required() }).unknown(true)), completeMarketplaceAuthorization);

router.use(authenticate, authorize('admin'));
router.post('/connections/:channel/authorize', validate(Joi.object({ storeKey })), beginMarketplaceAuthorization);
router.get('/connections', listMarketplaceConnections);
router.delete('/connections/:channel/:storeKey', disconnectMarketplace);

export default router;
