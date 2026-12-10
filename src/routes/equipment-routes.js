import { Router } from 'express';
import {
  createEquipment,
  deactivateEquipment,
  listEquipment,
  updateEquipment
} from '../controllers/equipment-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'), attachBranchScope);
router.post('/q', validate(requestSchemas.resourceList), listEquipment);
router.post('/', validate(requestSchemas.equipmentCreate), createEquipment);
router.patch('/:id', validateUuidParam, validate(requestSchemas.equipmentUpdate), updateEquipment);
router.delete('/:id', validateUuidParam, deactivateEquipment);

export default router;
