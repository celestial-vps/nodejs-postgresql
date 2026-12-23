import { Router } from 'express';
import {
  applyToPublicCareer,
  listPublicCareerOpenings,
  trackPublicCareerApplication
} from '../controllers/public-career-controller.js';
import { validate } from '../middleware/validate.js';
import { requestSchemas } from '../dto/request-schemas.js';

const router = Router();
router.get('/openings', listPublicCareerOpenings);
router.post('/applications', validate(requestSchemas.publicCareerApplication), applyToPublicCareer);
router.get('/applications/:token', validate(requestSchemas.publicCareerToken, 'params'), trackPublicCareerApplication);
export default router;
