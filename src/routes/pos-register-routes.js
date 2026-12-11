import { Router } from 'express';
import {
  createRegister,
  deactivateRegister,
  getFavorites,
  getPeripherals,
  getPreferences,
  listRegisters,
  updateFavorites,
  updatePeripherals,
  peripheralHeartbeat,
  updatePreferences,
  updateRegister
} from '../controllers/pos-register-controller.js';
import { posRegisterSchemas } from '../dto/pos-register-schemas.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate);

router.get('/', authorize('admin', 'cashier', 'kasir', 'salesman'), listRegisters);
router.post('/', authorize('admin'), validate(posRegisterSchemas.registerCreate), createRegister);
router.patch('/:id', authorize('admin'), validateUuidParam, validate(posRegisterSchemas.registerUpdate), updateRegister);
router.post('/:id/deactivate', authorize('admin'), validateUuidParam, deactivateRegister);
router.get('/:id/preferences', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, getPreferences);
router.put('/:id/preferences', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, validate(posRegisterSchemas.preferencesUpdate), updatePreferences);
router.get('/:id/peripherals', authorize('admin', 'cashier', 'kasir'), validateUuidParam, getPeripherals);
router.put('/:id/peripherals', authorize('admin'), validateUuidParam, validate(posRegisterSchemas.peripheralsUpdate), updatePeripherals);
router.post('/:id/peripherals/:deviceId/heartbeat', authorize('admin', 'cashier', 'kasir'), validateUuidParam, validate(posRegisterSchemas.peripheralHeartbeat), peripheralHeartbeat);
router.get('/:id/favorites', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, getFavorites);
router.put('/:id/favorites', authorize('admin', 'cashier', 'kasir', 'salesman'), validateUuidParam, validate(posRegisterSchemas.favoritesUpdate), updateFavorites);

export default router;
