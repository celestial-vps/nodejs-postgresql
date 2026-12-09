import { Router } from 'express';
import {
  createReward,
  fulfillRewardRedemption,
  listMyRewardRedemptions,
  listRewardRedemptions,
  listRewards,
  redeemReward,
  updateReward
} from '../controllers/loyalty-reward-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { loyaltyRewardSchemas as schemas } from '../dto/loyalty-reward-schemas.js';

const router = Router();
router.use(authenticate);
router.get('/rewards', authorize('admin', 'customer'), validateQuery(schemas.list), listRewards);
router.post('/rewards', authorize('admin'), validate(schemas.create), createReward);
router.patch('/rewards/:id', authorize('admin'), validateUuidParam, validate(schemas.update), updateReward);
router.post('/rewards/:id/redeem', authorize('customer'), validateUuidParam, validate(schemas.redeem), redeemReward);
router.get('/redemptions/me', authorize('customer'), validateQuery(schemas.list), listMyRewardRedemptions);
router.get('/redemptions', authorize('admin'), validateQuery(schemas.redemptionList), listRewardRedemptions);
router.patch('/redemptions/:id/fulfill', authorize('admin'), validateUuidParam, fulfillRewardRedemption);
export default router;
