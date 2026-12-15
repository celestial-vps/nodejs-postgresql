import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateUuidParam } from '../middleware/validate.js';
import { crmCampaignSchemas as schemas } from '../dto/crm-campaign-schemas.js';
import { activateCrmCampaign, createCrmCampaign, getCrmCampaignAudience, listCrmCampaigns, previewCrmAudience } from '../controllers/crm-campaign-controller.js';

const router = Router();
router.use(authenticate, authorize('admin'));
router.get('/', listCrmCampaigns);
router.post('/audience/preview', validate(schemas.audience), previewCrmAudience);
router.post('/', validate(schemas.create), createCrmCampaign);
router.get('/:id/audience', validateUuidParam, getCrmCampaignAudience);
router.post('/:id/activate', validateUuidParam, activateCrmCampaign);
export default router;
