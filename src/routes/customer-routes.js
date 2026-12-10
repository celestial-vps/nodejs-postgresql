import { Router } from 'express';
import {
  createCustomer,
  createMyAddress,
  deactivateCustomer,
  deleteMyAddress,
  getMyLoyaltyHistory,
  getMyCustomerProfile,
  getMyMarketingPreferences,
  getMyStoreCreditHistory,
  getCustomerRfmAnalytics,
  listCustomers,
  listMyAddresses,
  removeCustomerImage,
  updateCustomer,
  updateMyAddress,
  uploadCustomerImage,
  updateMyMarketingPreferences
} from '../controllers/customer-controller.js';
import {
  createMyOrderSchedule,
  listMyOrderDrafts,
  listMyOrderSchedules,
  markMyOrderDraftReviewed,
  setMyOrderScheduleActive
} from '../controllers/customer-order-schedule-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';
import { uploadProductImage } from '../middleware/upload-product-image.js';
import { customerMarketingPreferencesSchemas } from '../dto/customer-marketing-preferences-schemas.js';
import { customerAddressSchemas } from '../dto/customer-address-schemas.js';

const router = Router();

router.get('/me', authenticate, authorize('customer'), getMyCustomerProfile);
router.get('/me/marketing-preferences', authenticate, authorize('customer'), getMyMarketingPreferences);
router.put('/me/marketing-preferences', authenticate, authorize('customer'), validate(customerMarketingPreferencesSchemas.update), updateMyMarketingPreferences);
router.get('/me/addresses', authenticate, authorize('customer'), listMyAddresses);
router.post('/me/addresses', authenticate, authorize('customer'), validate(customerAddressSchemas.create), createMyAddress);
router.patch('/me/addresses/:id', authenticate, authorize('customer'), validateUuidParam, validate(customerAddressSchemas.update), updateMyAddress);
router.delete('/me/addresses/:id', authenticate, authorize('customer'), validateUuidParam, deleteMyAddress);
router.get('/me/store-credit', authenticate, authorize('customer'), getMyStoreCreditHistory);
router.get('/me/loyalty', authenticate, authorize('customer'), getMyLoyaltyHistory);
router.get('/me/order-schedules', authenticate, authorize('customer'), listMyOrderSchedules);
router.get('/analytics/rfm', authenticate, authorize('admin'), validateQuery(requestSchemas.customerRfmQuery), getCustomerRfmAnalytics);
router.get('/me/order-drafts', authenticate, authorize('customer'), listMyOrderDrafts);
router.patch('/me/order-drafts/:id/review', authenticate, authorize('customer'), validateUuidParam, markMyOrderDraftReviewed);
router.post('/me/order-schedules', authenticate, authorize('customer'), validate(requestSchemas.customerOrderScheduleCreate), createMyOrderSchedule);
router.patch('/me/order-schedules/:id', authenticate, authorize('customer'), validateUuidParam, validate(requestSchemas.customerOrderScheduleUpdate), setMyOrderScheduleActive);
router.post('/q', authenticate, authorize('admin', 'cashier', 'kasir', 'salesman'), validate(requestSchemas.resourceList), listCustomers);
router.post('/', authenticate, authorize('admin'), validate(requestSchemas.customerCreate), createCustomer);
router.patch('/:id', authenticate, authorize('admin'), validateUuidParam, validate(requestSchemas.customerUpdate), updateCustomer);
router.post('/:id/image', authenticate, authorize('admin'), validateUuidParam, uploadProductImage, uploadCustomerImage);
router.delete('/:id/image', authenticate, authorize('admin'), validateUuidParam, removeCustomerImage);
router.delete('/:id', authenticate, authorize('admin'), validateUuidParam, deactivateCustomer);

export default router;
