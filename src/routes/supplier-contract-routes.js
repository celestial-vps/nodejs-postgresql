import { Router } from 'express';
import {
  createSupplierContract,
  listSupplierContracts,
  setSupplierContractStatus
} from '../controllers/supplier-contract-controller.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateQuery, validateUuidParam } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();

router.use(authenticate, authorize('admin'));
router.get('/', validateQuery(requestSchemas.supplierContractList), listSupplierContracts);
router.post('/', validate(requestSchemas.supplierContractCreate), createSupplierContract);
router.patch('/:id/status', validateUuidParam, validate(requestSchemas.supplierContractStatus), setSupplierContractStatus);

export default router;
