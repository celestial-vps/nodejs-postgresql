import { Router } from 'express';
import Joi from 'joi';
import { equipmentCalibrations as controller } from '../controllers/operations-records-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
const calibrationSchema = Joi.object({
  equipmentId: Joi.string().guid({ version: ['uuidv4', 'uuidv5'] }).required(),
  certificateNumber: Joi.string().trim().min(2).max(120).required(),
  provider: Joi.string().trim().min(2).max(160).required(),
  calibratedOn: Joi.date().iso().required(),
  expiresOn: Joi.date().iso().min(Joi.ref('calibratedOn')).required(),
  result: Joi.string().valid('passed', 'conditional', 'failed').required(),
  documentReference: Joi.string().trim().max(500).allow('', null).default(null),
  notes: Joi.string().trim().max(1000).allow('', null).default(null)
});
const listSchema = Joi.object({
  validity: Joi.string().valid('all', 'expired', 'due_soon', 'valid', 'failed').default('all'),
  limit: Joi.number().integer().min(1).max(500).default(200)
});

router.get('/', validateQuery(listSchema), controller.list);
router.post('/', validate(calibrationSchema), controller.create);
router.put('/:id', validateUuidParam, validate(calibrationSchema), controller.update);
router.delete('/:id', validateUuidParam, controller.remove);
export default router;
