import { Router } from 'express';
import Joi from 'joi';
import { salesQuotations as controller } from '../controllers/operations-records-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'));
const lineSchema = Joi.object({
  description: Joi.string().trim().min(1).max(240).required(),
  quantity: Joi.number().positive().max(1000000).precision(3).required(),
  unitPrice: Joi.number().min(0).max(999999999).precision(2).required()
});
const quoteSchema = Joi.object({
  customerName: Joi.string().trim().min(2).max(160).required(),
  customerContact: Joi.string().trim().max(160).allow('', null).default(null),
  issuedOn: Joi.date().iso().required(),
  validUntil: Joi.date().iso().allow(null).default(null),
  lines: Joi.array().items(lineSchema).min(1).max(100).required(),
  discountAmount: Joi.number().min(0).max(999999999).precision(2).default(0),
  taxRate: Joi.number().min(0).max(100).precision(2).default(0),
  notes: Joi.string().trim().max(1000).allow('', null).default(null)
});
const listSchema = Joi.object({
  status: Joi.string().valid('all', 'draft', 'sent', 'accepted', 'rejected', 'expired').default('all'),
  search: Joi.string().trim().max(120).allow('').default(''),
  limit: Joi.number().integer().min(1).max(500).default(200)
});

router.get('/', validateQuery(listSchema), controller.list);
router.post('/', validate(quoteSchema), controller.create);
router.put('/:id', validateUuidParam, validate(quoteSchema), controller.update);
router.patch('/:id/status', validateUuidParam, validate(Joi.object({ status: Joi.string().valid('sent', 'accepted', 'rejected', 'expired').required() })), controller.changeStatus);
router.delete('/:id', validateUuidParam, controller.remove);
export default router;
