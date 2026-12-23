import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { CustomerPrivacyRepository } from '../repositories/customer-privacy-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { CustomerPrivacyDataRepository } from '../repositories/customer-privacy-data-repository.js';
const dataRepository = new CustomerPrivacyDataRepository();

const retentionCategories = new Set(['customer_profiles', 'support_content', 'marketing_preferences']);

export function createCustomerPrivacyService(db) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new CustomerPrivacyRepository(db);
  async function getCustomerForUser(userId, transaction) {
    const [customer] = await sqlRepository.getCustomerForUser({ userId }, transaction);
    if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Profil pelanggan tidak ditemukan');
    return customer;
  }

  return {
    async createRequest(user, { requestType, reason }) {
      const customer = await getCustomerForUser(user.id);
      try {
        const [request] = await sqlRepository.createRequest({
              id: randomUUID(), customerId: customer.id, requesterId: user.id,
              requestType, reason: reason || null
            });
        return request;
      } catch (error) {
        if (dataRepository.createRequestCondition(error)) {
          throw new AppError(409, 'PRIVACY_REQUEST_ALREADY_OPEN', 'Permintaan sejenis masih diproses');
        }
        throw error;
      }
    },

    async listRequests(user, { page = 1, limit = 20 } = {}) {
      if (user.role === 'admin') {
        const [data, countRows] = await Promise.all([
          sqlRepository.statementCustomerPrivacyRequests({ limit, offset: (page - 1) * limit }),
          sqlRepository.offsetCustomerPrivacyRequests()
        ]);
        return { data, pagination: { page, limit, total: countRows[0]?.total ?? 0 } };
      }
      const customer = await getCustomerForUser(user.id);
      const [data, countRows] = await Promise.all([
        sqlRepository.offsetCustomerPrivacyRequests2({ customerId: customer.id, limit, offset: (page - 1) * limit }),
        sqlRepository.offsetCustomerPrivacyRequests3({ customerId: customer.id })
      ]);
      return { data, pagination: { page, limit, total: countRows[0]?.total ?? 0 } };
    },

    async reviewRequest(id, { decision, note, reviewerId }) {
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      const [request] = await sqlRepository.reviewRequest({ id, status: nextStatus, note: note || null, reviewerId });
      if (!request) throw new AppError(409, 'PRIVACY_REQUEST_NOT_REVIEWABLE', 'Permintaan tidak ditemukan atau sudah ditinjau');
      return request;
    },

    async completeRequest(id, reviewerId) {
      return transactionManager.run(async (transaction) => {
        const [request] = await sqlRepository.completeRequest({ id }, transaction);
        if (!request || request.status !== 'approved') {
          throw new AppError(409, 'PRIVACY_REQUEST_NOT_APPROVED', 'Selesaikan hanya permintaan yang sudah disetujui');
        }
        if (request.requestType === 'erasure') {
          const [customer] = await sqlRepository.statementCustomers({ customerId: request.customerId }, transaction);
          if (Number(customer?.storeCreditBalance ?? 0) > 0 || Number(customer?.loyaltyPoints ?? 0) > 0) {
            throw new AppError(409, 'PRIVACY_ERASURE_BLOCKED', 'Selesaikan saldo store credit dan poin sebelum anonimisasi');
          }
          const [openReceivables] = await sqlRepository.statementAccountingOpenItems({ customerId: request.customerId }, transaction);
          if (Number(openReceivables.total) > 0) {
            throw new AppError(409, 'PRIVACY_ERASURE_BLOCKED', 'Selesaikan piutang terbuka sebelum anonimisasi');
          }
          await sqlRepository.statementUpdateCustomers({ customerId: request.customerId }, transaction);
          await sqlRepository.statementUpdateUsers({
                requesterId: request.requesterId,
                anonymizedEmail: `deleted+${request.requesterId}@privacy.invalid`
              }, transaction);
          await sqlRepository.statementUpdateSales({ customerId: request.customerId }, transaction);
          await sqlRepository.statementUpdateSupportTickets({ requesterId: request.requesterId }, transaction);
          await sqlRepository.statementUpdateSupportTicketMessages({ requesterId: request.requesterId }, transaction);
          await sqlRepository.statementUpdateProductWarrantyClaims({ customerId: request.customerId }, transaction);
          await sqlRepository.statementUpdatePosGiftCards({ customerId: request.customerId }, transaction);
          await sqlRepository.statementDeleteCustomerOrderSchedules({ customerId: request.customerId }, transaction);
        }
        const [completed] = await sqlRepository.statementUpdateCustomerPrivacyRequests({ id, reviewerId }, transaction);
        return completed;
      });
    },

    async exportCustomerData(user, requestId) {
      const customer = await getCustomerForUser(user.id);
      const [request] = await sqlRepository.exportCustomerDataCustomerPrivacyRequests({ requestId, customerId: customer.id });
      if (!request) throw new AppError(403, 'PRIVACY_EXPORT_NOT_APPROVED', 'Permintaan akses data belum disetujui');
      const [
        profile, addresses, sales, saleItems, returns, loyalty, storeCredit, returnRequests, warrantyClaims,
        rewardRedemptions, giftCards, orderSchedules, orderDrafts, supportTickets,
        supportMessages, privacyRequests, marketingPreferences
      ] = await Promise.all([
        sqlRepository.exportCustomerDataCustomers({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerAddresses({ customerId: customer.id }),
        sqlRepository.exportCustomerDataSales({ customerId: customer.id }),
        sqlRepository.exportCustomerDataSaleItems({ customerId: customer.id }),
        sqlRepository.exportCustomerDataSaleReturns({ customerId: customer.id }),
        sqlRepository.exportCustomerDataLoyaltyTransactions({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerStoreCreditTransactions({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerReturnRequests({ customerId: customer.id }),
        sqlRepository.exportCustomerDataProductWarrantyClaims({ customerId: customer.id }),
        sqlRepository.exportCustomerDataLoyaltyRewardRedemptions({ customerId: customer.id }),
        sqlRepository.exportCustomerDataPosGiftCards({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerOrderSchedules({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerOrderDrafts({ customerId: customer.id }),
        sqlRepository.exportCustomerDataSupportTickets({ userId: user.id }),
        sqlRepository.exportCustomerDataSupportTicketMessages({ userId: user.id }),
        sqlRepository.exportCustomerDataCustomerPrivacyRequests2({ customerId: customer.id }),
        sqlRepository.exportCustomerDataCustomerMarketingPreferences({ customerId: customer.id })
      ]);
      await sqlRepository.exportCustomerDataUpdateCustomerPrivacyRequests({ requestId });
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
      return sqlRepository.listRetentionPolicies();
    },

    async listRetentionCandidates({ limit = 100 } = {}) {
      const policies = await sqlRepository.listRetentionCandidatesCustomerPrivacyRetentionPolicies();
      const policyByCategory = new Map(policies.map((policy) => [policy.dataCategory, policy]));
      const profilePolicy = policyByCategory.get('customer_profiles');
      const supportPolicy = policyByCategory.get('support_content');
      const [data, supportContent] = await Promise.all([
        profilePolicy
          ? sqlRepository.listRetentionCandidatesCustomers({ retentionDays: profilePolicy.retentionDays, limit })
          : [],
        supportPolicy
          ? sqlRepository.listRetentionCandidatesSupportTicketMessages({ retentionDays: supportPolicy.retentionDays, limit })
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
      return transactionManager.run(async (transaction) => {
        const [policy] = await sqlRepository.redactExpiredSupportTicket({}, transaction);
        if (!policy) {
          throw new AppError(409, 'SUPPORT_RETENTION_POLICY_DISABLED', 'Aktifkan kebijakan retensi konten dukungan terlebih dahulu');
        }
        const [ticket] = await sqlRepository.statementSupportTickets({ id }, transaction);
        if (!ticket) throw new AppError(404, 'SUPPORT_TICKET_NOT_FOUND', 'Tiket dukungan tidak ditemukan');
        if (!['resolved', 'closed'].includes(ticket.status)) {
          throw new AppError(409, 'SUPPORT_TICKET_NOT_CLOSED', 'Hanya tiket selesai yang dapat ditinjau untuk retensi');
        }
        const [eligible] = await sqlRepository.statementQuery({ lastActivity: ticket.lastActivity, retentionDays: policy.retentionDays }, transaction);
        if (!eligible?.eligible) {
          throw new AppError(409, 'SUPPORT_TICKET_RETENTION_NOT_REACHED', 'Masa retensi tiket belum terlampaui');
        }
        await sqlRepository.statementUpdateSupportTickets2({ id }, transaction);
        await sqlRepository.statementUpdateSupportTicketMessages2({ id }, transaction);
        const [action] = await sqlRepository.statementInsertCustomerPrivacyRetentionActions({
              actionId: randomUUID(),
              targetId: id,
              reason: reason.trim(),
              reviewerId
            }, transaction);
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
      const [policy] = await sqlRepository.statementInsertCustomerPrivacyRetentionPolicies({ dataCategory, retentionDays, legalBasis, enabled, updatedBy });
      return policy;
    }
  };
}

const service = createCustomerPrivacyService();
export const customerPrivacyService = service;
