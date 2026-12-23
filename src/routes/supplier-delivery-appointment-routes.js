import { Router } from 'express';
import Joi from 'joi';
import { deliveryAppointments as controller } from '../controllers/operations-records-controller.js';
import { attachBranchScope, authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'), attachBranchScope);
const listSchema = Joi.object({
  from: Joi.date().iso().optional(),
  to: Joi.date().iso().optional(),
  status: Joi.string().valid('all', 'scheduled', 'arrived', 'unloading', 'completed', 'cancelled').default('all')
});
const createSchema = Joi.object({
  purchaseOrderId: Joi.string().guid({ version: ['uuidv4', 'uuidv5'] }).required(),
  dockCode: Joi.string().trim().min(1).max(40).required(),
  carrierName: Joi.string().trim().max(160).allow('', null).default(null),
  startsAt: Joi.date().iso().required(),
  endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
  notes: Joi.string().trim().max(1000).allow('', null).default(null)
});
const statusSchema = Joi.object({
  status: Joi.string().valid('arrived', 'unloading', 'completed', 'cancelled').required(),
  notes: Joi.string().trim().max(1000).allow('').optional()
});

router.get('/', validateQuery(listSchema), controller.list);
router.post('/', validate(createSchema), controller.schedule);
router.patch('/:id/status', validateUuidParam, validate(statusSchema), controller.changeStatus);

export default router;
