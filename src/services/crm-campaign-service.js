import { AppError } from '../utils/errors.js';
import { CrmCampaignRepository } from '../repositories/crm-campaign-repository.js';
import { transactions } from '../repositories/transaction-manager.js';
import { CrmCampaignDataRepository } from '../repositories/crm-campaign-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new CrmCampaignDataRepository();
const sqlRepository = new CrmCampaignRepository();

const rfmCte = `WITH customer_metrics AS (
  SELECT c.id, c.name, c.customer_code, c.email, c.phone,
    MAX(s.created_at)::date AS last_purchase_date, COUNT(s.id)::integer AS frequency,
    COALESCE(SUM(s.total), 0)::numeric(14,2) AS lifetime_value
  FROM customers c JOIN sales s ON s.customer_id=c.id AND s.status='done'
    AND s.created_at < (CAST(:asOf AS date) + INTERVAL '1 day')
  WHERE c.active=true GROUP BY c.id
), scored AS (
  SELECT customer_metrics.*,
    6-NTILE(5) OVER (ORDER BY last_purchase_date DESC) AS recency_score,
    NTILE(5) OVER (ORDER BY frequency) AS frequency_score,
    NTILE(5) OVER (ORDER BY lifetime_value) AS monetary_score
  FROM customer_metrics
), segmented AS (
  SELECT scored.*, CASE
    WHEN recency_score>=4 AND frequency_score>=4 AND monetary_score>=4 THEN 'champions'
    WHEN recency_score>=3 AND frequency_score>=4 THEN 'loyal'
    WHEN recency_score>=4 AND frequency_score<=2 THEN 'new'
    WHEN recency_score<=2 AND frequency_score>=3 THEN 'at_risk'
    WHEN recency_score<=2 THEN 'dormant'
    ELSE 'promising' END AS segment
  FROM scored
)`;

async function audienceFor({ segment, channel, asOf = new Date().toISOString().slice(0, 10), limit = null }) {
  const contactField = channel === 'email' ? 'c.email IS NOT NULL' : 'c.phone IS NOT NULL';
  const limitSql = limit ? 'LIMIT :limit' : '';
  return sqlRepository.audienceFor([rfmCte, contactField, limitSql], { asOf, segment, channel, ...(limit ? { limit } : {}) });
}

async function audienceCount({ segment, channel, asOf = new Date().toISOString().slice(0, 10) }) {
  const contactField = channel === 'email' ? 'c.email IS NOT NULL' : 'c.phone IS NOT NULL';
  const [result] = await sqlRepository.audienceCount([rfmCte, contactField], { asOf, segment, channel });
  return Number(result.count);
}

export const crmCampaignService = {
  async list() {
    const campaigns = await dataRepository.listCrmCampaignFindAll();
    const promotionIds = campaigns.map((campaign) => campaign.promotionId).filter(Boolean);
    const sales = promotionIds.length ? await sqlRepository.list({ promotionIds }) : [];
    const conversionByPromotion = new Map(sales.map((row) => [row.promotionId, row]));
    return campaigns.map((campaign) => ({
      ...campaign.toJSON(),
      ...(conversionByPromotion.get(campaign.promotionId) ?? { conversions: 0, uniqueCustomers: 0, attributedSales: '0.00' })
    }));
  },

  async previewAudience(input) {
    return { segment: input.segment, channel: input.channel, eligibleCount: await audienceCount(input) };
  },

  async create(input, actorId) {
    const couponCode = input.couponCode.trim().toUpperCase();
    const eligibleCount = await audienceCount({ segment: input.segment, channel: input.channel });
    return dataRepository.createCrmCampaignCreate(input, couponCode, eligibleCount, actorId);
  },

  async audience(campaignId) {
    const campaign = await dataRepository.audienceCrmCampaignFindByPk(campaignId);
    if (!campaign) throw new AppError(404, 'CRM_CAMPAIGN_NOT_FOUND', 'Kampanye CRM tidak ditemukan');
    return { campaign: campaign.name, segment: campaign.segment, channel: campaign.channel, customers: await audienceFor(campaign) };
  },

  async activate(campaignId, actorId) {
    return transactions.run(async (transaction) => {
      const campaign = await dataRepository.activateCrmCampaignFindByPk(campaignId, transaction);
      if (!campaign) throw new AppError(404, 'CRM_CAMPAIGN_NOT_FOUND', 'Kampanye CRM tidak ditemukan');
      if (campaign.status !== 'draft') throw new AppError(409, 'CRM_CAMPAIGN_NOT_DRAFT', 'Hanya kampanye draft yang dapat diaktifkan');
      const eligibleCount = await audienceCount(campaign);
      if (!eligibleCount) throw new AppError(409, 'CRM_CAMPAIGN_NO_CONSENTED_AUDIENCE', 'Tidak ada pelanggan pada segmen yang menyetujui kanal kampanye ini');
      const promotion = await dataRepository.activatePosPromotionCreate(campaign, actorId, transaction);
      await records.update(campaign, { status: 'active', promotionId: promotion.id, audienceCount: eligibleCount }, { transaction });
      return { ...campaign.toJSON(), promotion: promotion.toJSON(), audienceCount: eligibleCount };
    });
  }
};
