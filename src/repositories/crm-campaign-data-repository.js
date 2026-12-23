import { CrmCampaign, PosPromotion } from '../config/models.js';
import { randomUUID } from 'node:crypto';
/**
 * Sequelize model code of crm-campaign-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class CrmCampaignDataRepository {
  listCrmCampaignFindAll() {
    return CrmCampaign.findAll({ order: [['createdAt', 'DESC']], limit: 100 });
  }
  createCrmCampaignCreate(input, couponCode, eligibleCount, actorId) {
    return CrmCampaign.create({
      id: randomUUID(), ...input, couponCode, audienceCount: eligibleCount, status: 'draft', createdBy: actorId
    });
  }
  audienceCrmCampaignFindByPk(campaignId) {
    return CrmCampaign.findByPk(campaignId);
  }
  activateCrmCampaignFindByPk(campaignId, transaction) {
    return CrmCampaign.findByPk(campaignId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  activatePosPromotionCreate(campaign, actorId, transaction) {
    return PosPromotion.create({
        id: randomUUID(), name: campaign.name, code: campaign.couponCode,
        promotionType: campaign.offerType, value: campaign.offerValue,
        minimumSubtotal: campaign.minimumSubtotal, startsAt: campaign.startsAt, endsAt: campaign.endsAt,
        active: true, createdBy: actorId
      }, { transaction });
  }
}
