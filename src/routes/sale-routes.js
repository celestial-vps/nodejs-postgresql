import { Router } from 'express';
import { create, get } from '../controllers/sale-controller.js';
import { authenticate } from '../middleware/auth.js';
import { validate, validateHeader, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate);
router.param('id', validateUuidParam);
router.post(
  '/',
  validateHeader(requestSchemas.idempotencyKey, 'idempotency-key', 'idempotencyKey'),
  validate(requestSchemas.saleCreate),
  create
);
router.get('/:id', get);

export default router;
