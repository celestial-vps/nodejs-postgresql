import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { customerEngagementSchemas as schemas } from '../dto/customer-engagement-schemas.js';
import {
  addCompatibility, addWishlist, cancelStockSubscription, listMySurveys,
  listStockSubscriptions, listWishlist, recommendations, removeWishlist,
  subscribeToStock, submitSurvey, createWishlistShare, getSharedWishlist, revokeWishlistShare,
  listCompatibilities, removeCompatibility
} from '../controllers/customer-engagement-controller.js';

const router = Router();
router.get('/wishlist/shared/:token', validate(schemas.shareToken, 'params'), getSharedWishlist);
router.use(authenticate);
router.get('/wishlist', authorize('customer'), listWishlist);
router.post('/wishlist', authorize('customer'), validate(schemas.wishlistCreate), addWishlist);
router.delete('/wishlist/:productId', authorize('customer'), validate(schemas.productParams, 'params'), removeWishlist);
router.post('/wishlist/shares', authorize('customer'), createWishlistShare);
router.delete('/wishlist/shares/:id', authorize('customer'), validate(schemas.shareId, 'params'), revokeWishlistShare);
router.get('/stock-subscriptions', authorize('customer'), listStockSubscriptions);
router.post('/stock-subscriptions', authorize('customer'), validate(schemas.wishlistCreate), subscribeToStock);
router.delete('/stock-subscriptions/:productId', authorize('customer'), validate(schemas.productParams, 'params'), cancelStockSubscription);
router.get('/products/:productId/recommendations', authorize('customer'), validate(schemas.productParams, 'params'), recommendations);
router.post('/surveys', authorize('customer'), validate(schemas.surveyCreate), submitSurvey);
router.get('/surveys', authorize('customer'), listMySurveys);
router.get('/compatibilities', authorize('admin'), validateQuery(schemas.compatibilityList), listCompatibilities);
router.post('/compatibilities', authorize('admin'), validate(schemas.compatibilityCreate), addCompatibility);
router.delete('/compatibilities/:id', authorize('admin'), validate(schemas.compatibilityId, 'params'), removeCompatibility);

export default router;
