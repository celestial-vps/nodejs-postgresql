import { Router } from 'express';
import Joi from 'joi';
import { competitorPrices as controller } from '../controllers/operations-records-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';

const router = Router();
router.use(authenticate, authorize('admin'));
const uuid = () => Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const observationSchema = Joi.object({
  productId: uuid().required(),
  branchId: uuid().allow(null).default(null),
  competitorName: Joi.string().trim().min(2).max(160).required(),
  competitorPrice: Joi.number().min(0).max(999999999999).precision(2).required(),
  observedOn: Joi.date().iso().required(),
  source: Joi.string().trim().max(300).allow('', null).default(null),
  notes: Joi.string().trim().max(1000).allow('', null).default(null)
});

router.get('/', validateQuery(Joi.object({ productId: uuid().optional(), limit: Joi.number().integer().min(1).max(500).default(200) })), controller.list);
router.post('/', validate(observationSchema), controller.create);
router.put('/:id', validateUuidParam, validate(observationSchema), controller.update);
router.delete('/:id', validateUuidParam, controller.remove);
export default router;
