import { randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { CrmCampaign, PosPromotion } from '../config/models.js';
import { AppError } from '../utils/errors.js';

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
  return sequelize.query(`${rfmCte}
    SELECT s.id, s.name, s.customer_code AS "customerCode", s.email, s.phone,
      s.last_purchase_date AS "lastPurchaseDate", s.lifetime_value AS "lifetimeValue", s.segment
    FROM segmented s
    JOIN customer_marketing_preferences mp ON mp.customer_id=s.id AND mp.channel=:channel AND mp.consent=true
    JOIN customers c ON c.id=s.id
    WHERE s.segment=:segment AND ${contactField}
    ORDER BY s.lifetime_value DESC, s.last_purchase_date DESC ${limitSql}`, {
    replacements: { asOf, segment, channel, ...(limit ? { limit } : {}) }, type: QueryTypes.SELECT
  });
}

async function audienceCount({ segment, channel, asOf = new Date().toISOString().slice(0, 10) }) {
  const contactField = channel === 'email' ? 'c.email IS NOT NULL' : 'c.phone IS NOT NULL';
  const [result] = await sequelize.query(`${rfmCte}
    SELECT COUNT(*)::integer AS count FROM segmented s
    JOIN customer_marketing_preferences mp ON mp.customer_id=s.id AND mp.channel=:channel AND mp.consent=true
    JOIN customers c ON c.id=s.id WHERE s.segment=:segment AND ${contactField}`, {
    replacements: { asOf, segment, channel }, type: QueryTypes.SELECT
  });
  return Number(result.count);
}

export const crmCampaignService = {
  async list() {
    const campaigns = await CrmCampaign.findAll({ order: [['createdAt', 'DESC']], limit: 100 });
    const promotionIds = campaigns.map((campaign) => campaign.promotionId).filter(Boolean);
    const sales = promotionIds.length ? await sequelize.query(`SELECT promotion_id AS "promotionId",
      COUNT(*)::integer AS conversions, COUNT(DISTINCT customer_id)::integer AS "uniqueCustomers",
      COALESCE(SUM(total),0)::numeric(14,2) AS "attributedSales"
      FROM sales WHERE status='done' AND promotion_id IN (:promotionIds) GROUP BY promotion_id`, {
      replacements: { promotionIds }, type: QueryTypes.SELECT
    }) : [];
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
    return CrmCampaign.create({
      id: randomUUID(), ...input, couponCode, audienceCount: eligibleCount, status: 'draft', createdBy: actorId
    });
  },

  async audience(campaignId) {
    const campaign = await CrmCampaign.findByPk(campaignId);
    if (!campaign) throw new AppError(404, 'CRM_CAMPAIGN_NOT_FOUND', 'Kampanye CRM tidak ditemukan');
    return { campaign: campaign.name, segment: campaign.segment, channel: campaign.channel, customers: await audienceFor(campaign) };
  },

  async activate(campaignId, actorId) {
    return sequelize.transaction(async (transaction) => {
      const campaign = await CrmCampaign.findByPk(campaignId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!campaign) throw new AppError(404, 'CRM_CAMPAIGN_NOT_FOUND', 'Kampanye CRM tidak ditemukan');
      if (campaign.status !== 'draft') throw new AppError(409, 'CRM_CAMPAIGN_NOT_DRAFT', 'Hanya kampanye draft yang dapat diaktifkan');
      const eligibleCount = await audienceCount(campaign);
      if (!eligibleCount) throw new AppError(409, 'CRM_CAMPAIGN_NO_CONSENTED_AUDIENCE', 'Tidak ada pelanggan pada segmen yang menyetujui kanal kampanye ini');
      const promotion = await PosPromotion.create({
        id: randomUUID(), name: campaign.name, code: campaign.couponCode,
        promotionType: campaign.offerType, value: campaign.offerValue,
        minimumSubtotal: campaign.minimumSubtotal, startsAt: campaign.startsAt, endsAt: campaign.endsAt,
        active: true, createdBy: actorId
      }, { transaction });
      await campaign.update({ status: 'active', promotionId: promotion.id, audienceCount: eligibleCount }, { transaction });
      return { ...campaign.toJSON(), promotion: promotion.toJSON(), audienceCount: eligibleCount };
    });
  }
};
