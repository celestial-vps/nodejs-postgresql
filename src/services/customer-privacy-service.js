import { randomUUID } from 'node:crypto';
import { QueryTypes, UniqueConstraintError } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

const retentionCategories = new Set(['customer_profiles', 'support_content', 'marketing_preferences']);

export function createCustomerPrivacyService(db = sequelize) {
  async function getCustomerForUser(userId, transaction) {
    const [customer] = await db.query(
      `SELECT id, user_id AS "userId", store_credit_balance AS "storeCreditBalance",
              loyalty_points AS "loyaltyPoints"
       FROM customers WHERE user_id = :userId AND active = true`,
      { replacements: { userId }, type: QueryTypes.SELECT, transaction }
    );
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async createRequest(user, { requestType, reason }) {
      const customer = await getCustomerForUser(user.id);
      try {
        const [request] = await db.query(
          `INSERT INTO customer_privacy_requests
             (id, customer_id, requester_id, request_type, reason)
           VALUES (:id, :customerId, :requesterId, :requestType, :reason)
           RETURNING id, customer_id AS "customerId", request_type AS "requestType",
                     status, reason, decision_note AS "decisionNote",
                     created_at AS "createdAt", updated_at AS "updatedAt"`,
          {
            replacements: {
              id: randomUUID(), customerId: customer.id, requesterId: user.id,
              requestType, reason: reason || null
            },
            type: QueryTypes.SELECT
          }
        );
        return request;
      } catch (error) {
        if (error instanceof UniqueConstraintError
          || error?.original?.code === '23505'
          || error?.parent?.code === '23505') {
          throw new AppError(409, 'PRIVACY_REQUEST_ALREADY_OPEN', 'Permintaan sejenis masih diproses');
        }
        throw error;
      }
    },

    async listRequests(user, { page = 1, limit = 20 } = {}) {
      if (user.role === 'admin') {
        const [data, countRows] = await Promise.all([
          db.query(
            `SELECT r.id, r.customer_id AS "customerId", c.name AS "customerName",
                    r.requester_id AS "requesterId", r.request_type AS "requestType",
                    r.status, r.reason, r.decision_note AS "decisionNote",
                    r.reviewed_by AS "reviewedBy", r.reviewed_at AS "reviewedAt",
                    r.completed_at AS "completedAt", r.last_exported_at AS "lastExportedAt",
                    r.created_at AS "createdAt"
             FROM customer_privacy_requests r
             JOIN customers c ON c.id = r.customer_id
             ORDER BY r.created_at DESC, r.id
             LIMIT :limit OFFSET :offset`,
            { replacements: { limit, offset: (page - 1) * limit }, type: QueryTypes.SELECT }
          ),
          db.query('SELECT count(*)::integer AS total FROM customer_privacy_requests', {
            type: QueryTypes.SELECT
          })
        ]);
        return { data, pagination: { page, limit, total: countRows[0]?.total ?? 0 } };
      }
      const customer = await getCustomerForUser(user.id);
      const [data, countRows] = await Promise.all([
        db.query(
          `SELECT id, request_type AS "requestType", status, reason,
                  decision_note AS "decisionNote", reviewed_at AS "reviewedAt",
                  completed_at AS "completedAt", last_exported_at AS "lastExportedAt",
                  created_at AS "createdAt"
           FROM customer_privacy_requests
           WHERE customer_id = :customerId
           ORDER BY created_at DESC, id LIMIT :limit OFFSET :offset`,
          {
            replacements: { customerId: customer.id, limit, offset: (page - 1) * limit },
            type: QueryTypes.SELECT
          }
        ),
        db.query('SELECT count(*)::integer AS total FROM customer_privacy_requests WHERE customer_id = :customerId', {
          replacements: { customerId: customer.id }, type: QueryTypes.SELECT
        })
      ]);
      return { data, pagination: { page, limit, total: countRows[0]?.total ?? 0 } };
    },

    async reviewRequest(id, { decision, note, reviewerId }) {
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      const [request] = await db.query(
        `UPDATE customer_privacy_requests
         SET status = :status, decision_note = :note, reviewed_by = :reviewerId,
             reviewed_at = now(), updated_at = now()
         WHERE id = :id AND status = 'submitted'
         RETURNING id, request_type AS "requestType", status,
                   decision_note AS "decisionNote", reviewed_at AS "reviewedAt"`,
        {
          replacements: { id, status: nextStatus, note: note || null, reviewerId },
          type: QueryTypes.SELECT
        }
      );
      if (!request) throw new AppError(409, 'PRIVACY_REQUEST_NOT_REVIEWABLE', 'Permintaan tidak ditemukan atau sudah ditinjau');
      return request;
    },

    async completeRequest(id, reviewerId) {
      return db.transaction(async (transaction) => {
        const [request] = await db.query(
          `SELECT id, customer_id AS "customerId", requester_id AS "requesterId",
                  request_type AS "requestType", status
           FROM customer_privacy_requests WHERE id = :id FOR UPDATE`,
          { replacements: { id }, type: QueryTypes.SELECT, transaction }
        );
        if (!request || request.status !== 'approved') {
          throw new AppError(409, 'PRIVACY_REQUEST_NOT_APPROVED', 'Selesaikan hanya permintaan yang sudah disetujui');
        }
        if (request.requestType === 'erasure') {
          const [customer] = await db.query(
            `SELECT store_credit_balance AS "storeCreditBalance", loyalty_points AS "loyaltyPoints"
             FROM customers WHERE id = :customerId FOR UPDATE`,
            { replacements: { customerId: request.customerId }, type: QueryTypes.SELECT, transaction }
          );
          if (Number(customer?.storeCreditBalance ?? 0) > 0 || Number(customer?.loyaltyPoints ?? 0) > 0) {
            throw new AppError(409, 'PRIVACY_ERASURE_BLOCKED', 'Selesaikan saldo store credit dan poin sebelum anonimisasi');
          }
          const [openReceivables] = await db.query(
            `SELECT count(*)::integer AS total FROM accounting_open_items
             WHERE customer_id = :customerId AND kind = 'receivable' AND status <> 'paid'`,
            { replacements: { customerId: request.customerId }, type: QueryTypes.SELECT, transaction }
          );
          if (Number(openReceivables.total) > 0) {
            throw new AppError(409, 'PRIVACY_ERASURE_BLOCKED', 'Selesaikan piutang terbuka sebelum anonimisasi');
          }
          await db.query(
            `UPDATE customers SET name = 'Pelanggan teranonimkan', phone = NULL, email = NULL,
                    address = NULL, notes = NULL, customer_code = NULL, customer_type = NULL,
                    company_name = NULL, latitude = NULL, longitude = NULL, image_url = NULL,
                    active = false, updated_at = now()
             WHERE id = :customerId`,
            { replacements: { customerId: request.customerId }, transaction }
          );
          await db.query(
            `UPDATE users SET name = 'Pelanggan teranonimkan',
                    email = :anonymizedEmail, phone = NULL, active = false,
                    auth_version = auth_version + 1, updated_at = now()
             WHERE id = :requesterId`,
            {
              replacements: {
                requesterId: request.requesterId,
                anonymizedEmail: `deleted+${request.requesterId}@privacy.invalid`
              },
              transaction
            }
          );
          await db.query(
            `UPDATE sales SET customer_email = NULL, customer_phone = NULL
             WHERE customer_id = :customerId`,
            { replacements: { customerId: request.customerId }, transaction }
          );
          await db.query(
            `UPDATE support_tickets SET subject = '[redacted per privacy request]', updated_at = now()
             WHERE requester_id = :requesterId`,
            { replacements: { requesterId: request.requesterId }, transaction }
          );
          await db.query(
            `UPDATE support_ticket_messages
             SET message = '[redacted per privacy request]'
             WHERE ticket_id IN (
               SELECT id FROM support_tickets WHERE requester_id = :requesterId
             )`,
            { replacements: { requesterId: request.requesterId }, transaction }
          );
          await db.query(
            `UPDATE product_warranty_claims
             SET issue_description = '[redacted per privacy request]',
                 resolution_notes = NULL, updated_at = now()
             WHERE customer_id = :customerId`,
            { replacements: { customerId: request.customerId }, transaction }
          );
          await db.query(
            `UPDATE pos_gift_cards SET customer_id = NULL, updated_at = now()
             WHERE customer_id = :customerId`,
            { replacements: { customerId: request.customerId }, transaction }
          );
          await db.query(
            `DELETE FROM customer_order_schedules WHERE customer_id = :customerId`,
            { replacements: { customerId: request.customerId }, transaction }
          );
        }
        const [completed] = await db.query(
          `UPDATE customer_privacy_requests
           SET status = 'completed', reviewed_by = COALESCE(reviewed_by, :reviewerId),
               completed_at = now(), updated_at = now()
           WHERE id = :id
           RETURNING id, request_type AS "requestType", status, completed_at AS "completedAt"`,
          { replacements: { id, reviewerId }, type: QueryTypes.SELECT, transaction }
        );
        return completed;
      });
    },

    async exportCustomerData(user, requestId) {
      const customer = await getCustomerForUser(user.id);
      const [request] = await db.query(
        `SELECT id FROM customer_privacy_requests
         WHERE id = :requestId AND customer_id = :customerId
           AND request_type = 'access' AND status IN ('approved', 'completed')`,
        { replacements: { requestId, customerId: customer.id }, type: QueryTypes.SELECT }
      );
      if (!request) throw new AppError(403, 'PRIVACY_EXPORT_NOT_APPROVED', 'Permintaan akses data belum disetujui');
      const [
        profile, addresses, sales, saleItems, returns, loyalty, storeCredit, returnRequests, warrantyClaims,
        rewardRedemptions, giftCards, orderSchedules, orderDrafts, supportTickets,
        supportMessages, privacyRequests, marketingPreferences
      ] = await Promise.all([
        db.query(
          `SELECT id, name, phone, email, address, customer_code AS "customerCode",
                  customer_type AS "customerType", company_name AS "companyName",
                  created_at AS "createdAt", updated_at AS "updatedAt"
           FROM customers WHERE id = :customerId`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT label, recipient_name AS "recipientName", phone, address, city, province,
                  postal_code AS "postalCode", notes, is_default AS "isDefault",
                  created_at AS "createdAt"
           FROM customer_addresses WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, created_at AS "createdAt", channel, total, status, payment_method AS "paymentMethod"
           FROM sales WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT si.sale_id AS "saleId", si.product_name AS "productName", si.sku,
                  si.unit_price AS "unitPrice", si.quantity, si.line_total AS "lineTotal"
           FROM sale_items si JOIN sales s ON s.id = si.sale_id
           WHERE s.customer_id = :customerId ORDER BY si.created_at`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT sr.id, sr.created_at AS "createdAt", sr.refund_amount AS "refundAmount", sr.reason
           FROM sale_returns sr JOIN sales s ON s.id = sr.sale_id
           WHERE s.customer_id = :customerId ORDER BY sr.created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT transaction_type AS "transactionType", points, description, created_at AS "createdAt"
           FROM loyalty_transactions WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT transaction_type AS "transactionType", amount, balance_after AS "balanceAfter",
                  created_at AS "createdAt"
           FROM customer_store_credit_transactions WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, request_data AS "requestData", status, decision_note AS "decisionNote",
                  decision_at AS "decisionAt", created_at AS "createdAt"
           FROM customer_return_requests WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, sale_id AS "saleId", quantity, issue_description AS "issueDescription",
                  status, resolution_notes AS "resolutionNotes", created_at AS "createdAt",
                  resolved_at AS "resolvedAt"
           FROM product_warranty_claims WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT r.id, r.status, r.fulfilled_at AS "fulfilledAt", r.created_at AS "createdAt",
                  reward.name AS "rewardName", lt.points
           FROM loyalty_reward_redemptions r
           JOIN loyalty_rewards reward ON reward.id = r.reward_id
           JOIN loyalty_transactions lt ON lt.id = r.loyalty_transaction_id
           WHERE r.customer_id = :customerId ORDER BY r.created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, last_four AS "lastFour", initial_balance AS "initialBalance",
                  balance, expires_at AS "expiresAt", status, created_at AS "createdAt"
           FROM pos_gift_cards WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, name, frequency, interval_count AS "intervalCount", anchor_day AS "anchorDay",
                  items, active, next_run_at AS "nextRunAt", created_at AS "createdAt"
           FROM customer_order_schedules WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, scheduled_for AS "scheduledFor", items, status, created_at AS "createdAt"
           FROM customer_order_drafts WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT id, subject, status, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM support_tickets WHERE requester_id = :userId ORDER BY created_at DESC`,
          { replacements: { userId: user.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT m.ticket_id AS "ticketId", m.message, m.created_at AS "createdAt"
           FROM support_ticket_messages m
           JOIN support_tickets t ON t.id = m.ticket_id
           WHERE t.requester_id = :userId ORDER BY m.created_at`,
          { replacements: { userId: user.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT request_type AS "requestType", status, reason,
                  decision_note AS "decisionNote", reviewed_at AS "reviewedAt",
                  completed_at AS "completedAt", created_at AS "createdAt"
           FROM customer_privacy_requests WHERE customer_id = :customerId ORDER BY created_at DESC`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        ),
        db.query(
          `SELECT p.channel, p.consent, p.source, p.changed_at AS "changedAt",
                  e.previous_consent AS "previousConsent", e.new_consent AS "newConsent",
                  e.created_at AS "consentChangedAt"
           FROM customer_marketing_preferences p
           LEFT JOIN customer_marketing_consent_events e
             ON e.customer_id = p.customer_id AND e.channel = p.channel
           WHERE p.customer_id = :customerId
           ORDER BY e.created_at DESC NULLS LAST`,
          { replacements: { customerId: customer.id }, type: QueryTypes.SELECT }
        )
      ]);
      await db.query(
        `UPDATE customer_privacy_requests SET last_exported_at = now(), updated_at = now()
         WHERE id = :requestId`,
        { replacements: { requestId } }
      );
      return {
        exportedAt: new Date().toISOString(),
        profile: profile[0] ?? null,
        addresses,
        sales,
        saleItems,
        returns,
        loyalty,
        storeCredit,
        returnRequests,
        warrantyClaims,
        rewardRedemptions,
        giftCards,
        orderSchedules,
        orderDrafts,
        supportTickets,
        supportMessages,
        privacyRequests,
        marketingPreferences,
        notice: 'Dokumen akuntansi dan catatan audit dipertahankan sesuai kewajiban retensi.'
      };
    },

    async listRetentionPolicies() {
      return db.query(
        `SELECT data_category AS "dataCategory", retention_days AS "retentionDays",
                legal_basis AS "legalBasis", enabled, updated_at AS "updatedAt"
         FROM customer_privacy_retention_policies ORDER BY data_category`,
        { type: QueryTypes.SELECT }
      );
    },

    async listRetentionCandidates({ limit = 100 } = {}) {
      const policies = await db.query(
        `SELECT data_category AS "dataCategory", retention_days AS "retentionDays"
         FROM customer_privacy_retention_policies WHERE enabled = true`,
        { type: QueryTypes.SELECT }
      );
      const policyByCategory = new Map(policies.map((policy) => [policy.dataCategory, policy]));
      const profilePolicy = policyByCategory.get('customer_profiles');
      const supportPolicy = policyByCategory.get('support_content');
      const [data, supportContent] = await Promise.all([
        profilePolicy
          ? db.query(
              `SELECT c.id, c.name, c.email, c.phone, c.updated_at AS "lastProfileUpdate",
                      MAX(s.created_at) AS "lastSaleAt"
               FROM customers c
               LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'done'
               WHERE c.active = true
               GROUP BY c.id
               HAVING COALESCE(MAX(s.created_at), c.updated_at) <
                        now() - make_interval(days => :retentionDays)
                 AND c.store_credit_balance = 0 AND c.loyalty_points = 0
                 AND NOT EXISTS (
                   SELECT 1 FROM accounting_open_items oi
                   WHERE oi.customer_id = c.id AND oi.kind = 'receivable' AND oi.status <> 'paid'
                 )
               ORDER BY COALESCE(MAX(s.created_at), c.updated_at)
               LIMIT :limit`,
              {
                replacements: { retentionDays: profilePolicy.retentionDays, limit },
                type: QueryTypes.SELECT
              }
            )
          : [],
        supportPolicy
          ? db.query(
              `SELECT t.id, t.subject, t.status, t.updated_at AS "lastActivity",
                      t.requester_id AS "requesterId",
                      (SELECT count(*)::integer FROM support_ticket_messages m WHERE m.ticket_id = t.id)
                        AS "messageCount"
               FROM support_tickets t
               WHERE t.status IN ('resolved', 'closed')
                 AND t.updated_at < now() - make_interval(days => :retentionDays)
                 AND t.subject <> '[redacted per retention policy]'
               ORDER BY t.updated_at
               LIMIT :limit`,
              {
                replacements: { retentionDays: supportPolicy.retentionDays, limit },
                type: QueryTypes.SELECT
              }
            )
          : []
      ]);
      return {
        enabled: Boolean(profilePolicy),
        retentionDays: profilePolicy?.retentionDays ?? null,
        data,
        supportContent: {
          enabled: Boolean(supportPolicy),
          retentionDays: supportPolicy?.retentionDays ?? null,
          data: supportContent
        },
        marketingPreferences: {
          enabled: Boolean(policyByCategory.get('marketing_preferences')),
          supported: false,
          data: []
        }
      };
    },

    async redactExpiredSupportTicket(id, reviewerId, reason) {
      if (typeof reason !== 'string' || reason.trim().length < 5) {
        throw new AppError(400, 'RETENTION_REVIEW_REASON_REQUIRED', 'Alasan tinjauan minimal 5 karakter');
      }
      return db.transaction(async (transaction) => {
        const [policy] = await db.query(
          `SELECT retention_days AS "retentionDays"
           FROM customer_privacy_retention_policies
           WHERE data_category = 'support_content' AND enabled = true`,
          { type: QueryTypes.SELECT, transaction }
        );
        if (!policy) {
          throw new AppError(409, 'SUPPORT_RETENTION_POLICY_DISABLED', 'Aktifkan kebijakan retensi konten dukungan terlebih dahulu');
        }
        const [ticket] = await db.query(
          `SELECT id, status, updated_at AS "lastActivity"
           FROM support_tickets WHERE id = :id FOR UPDATE`,
          { replacements: { id }, type: QueryTypes.SELECT, transaction }
        );
        if (!ticket) throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
        if (!['resolved', 'closed'].includes(ticket.status)) {
          throw new AppError(409, 'SUPPORT_TICKET_NOT_CLOSED', 'Hanya tiket selesai yang dapat ditinjau untuk retensi');
        }
        const [eligible] = await db.query(
          `SELECT (CAST(:lastActivity AS timestamptz) <
                    now() - make_interval(days => :retentionDays)) AS eligible`,
          {
            replacements: { lastActivity: ticket.lastActivity, retentionDays: policy.retentionDays },
            type: QueryTypes.SELECT,
            transaction
          }
        );
        if (!eligible?.eligible) {
          throw new AppError(409, 'SUPPORT_TICKET_RETENTION_NOT_REACHED', 'Masa retensi tiket belum terlampaui');
        }
        await db.query(
          `UPDATE support_tickets
           SET subject = '[redacted per retention policy]', updated_at = now()
           WHERE id = :id`,
          { replacements: { id }, transaction }
        );
        await db.query(
          `UPDATE support_ticket_messages
           SET message = '[redacted per retention policy]'
           WHERE ticket_id = :id`,
          { replacements: { id }, transaction }
        );
        const [action] = await db.query(
          `INSERT INTO customer_privacy_retention_actions
             (id, data_category, target_id, action, reason, reviewed_by)
           VALUES (:actionId, 'support_content', :targetId, 'redact_ticket_content', :reason, :reviewerId)
           RETURNING id`,
          {
            replacements: {
              actionId: randomUUID(),
              targetId: id,
              reason: reason.trim(),
              reviewerId
            },
            type: QueryTypes.SELECT,
            transaction
          }
        );
        return {
          id,
          status: ticket.status,
          redacted: true,
          reviewId: action.id,
          reviewedBy: reviewerId
        };
      });
    },

    async upsertRetentionPolicy({ dataCategory, retentionDays, legalBasis, enabled, updatedBy }) {
      if (!retentionCategories.has(dataCategory)) {
        throw new AppError(400, 'INVALID_PRIVACY_DATA_CATEGORY', 'Kategori retensi tidak didukung');
      }
      if (dataCategory === 'marketing_preferences' && enabled) {
        throw new AppError(409, 'RETENTION_CATEGORY_UNSUPPORTED', 'Preferensi pemasaran belum memiliki sumber data terpisah yang aman untuk diproses');
      }
      const [policy] = await db.query(
        `INSERT INTO customer_privacy_retention_policies
           (data_category, retention_days, legal_basis, enabled, updated_by)
         VALUES (:dataCategory, :retentionDays, :legalBasis, :enabled, :updatedBy)
         ON CONFLICT (data_category) DO UPDATE SET
           retention_days = EXCLUDED.retention_days, legal_basis = EXCLUDED.legal_basis,
           enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING data_category AS "dataCategory", retention_days AS "retentionDays",
                   legal_basis AS "legalBasis", enabled, updated_at AS "updatedAt"`,
        { replacements: { dataCategory, retentionDays, legalBasis, enabled, updatedBy }, type: QueryTypes.SELECT }
      );
      return policy;
    }
  };
}

const service = createCustomerPrivacyService();
export const customerPrivacyService = service;
