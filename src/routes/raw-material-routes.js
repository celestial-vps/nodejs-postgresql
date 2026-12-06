import { Router } from 'express';
import {
  createRawMaterial,
  deactivateRawMaterial,
  listRawMaterials,
  updateRawMaterial
} from '../controllers/raw-material-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.post('/q', validate(requestSchemas.resourceList), listRawMaterials);
router.post('/', validate(requestSchemas.rawMaterialCreate), createRawMaterial);
router.patch('/:id', validateUuidParam, validate(requestSchemas.rawMaterialUpdate), updateRawMaterial);
router.delete('/:id', validateUuidParam, deactivateRawMaterial);

export default router;
