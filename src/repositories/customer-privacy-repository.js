import { fn, col, where as sqlWhere, Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { decryptTaxIdentity } from '../utils/field-crypto.js';
import {
  AccountingOpenItem, Customer, CustomerPrivacyRequest, Sale, SaleItem, SaleReturn, SupportTicket, ProductWarrantyClaim, PosGiftCard,
  CustomerOrderSchedule, CustomerAddress, LoyaltyReward, LoyaltyRewardRedemption, LoyaltyTransaction, CustomerStoreCreditTransaction,
  CustomerReturnRequest, CustomerOrderDraft, CustomerPrivacyRetentionPolicy, SupportTicketMessage, CustomerPrivacyRetentionAction,
  CustomerMarketingConsentEvent, CustomerMarketingPreference, User
} from '../config/models.js';
import { insertReturning, updateReturning, upsertReturning } from './model-rows.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The moment `retentionDays` days ago (records last active before it are past retention). */
function retentionCutoff(retentionDays) {
  return new Date(Date.now() - Number(retentionDays) * DAY_MS);
}
const writeResult = (rowCount) => [[], { rowCount }];
const redactedByRequest = '[redacted per privacy request]';

/**
 * Data access for customer-privacy-service.js. Methods are named after the service method that uses them and return
 * the row shapes the service reads.
 */
export class CustomerPrivacyRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  getCustomerForUser(params = {}, transaction = undefined) {
    return Customer.findAll({ attributes: ['id', 'userId', 'storeCreditBalance', 'loyaltyPoints'], where: { userId: params.userId, active: true }, raw: true, transaction });
  }
  createRequest(params = {}, transaction = undefined) {
    return insertReturning(CustomerPrivacyRequest, { id: params.id, customerId: params.customerId, requesterId: params.requesterId, requestType: params.requestType, reason: params.reason }, { transaction }, ['id', 'customerId', 'requestType', 'status', 'reason', 'decisionNote', 'createdAt', 'updatedAt']);
  }
  /** All privacy requests with the customer name, newest first (admin list). */
  statementCustomerPrivacyRequests(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.findAll({
      attributes: ['id', 'customerId', [col('customer.name'), 'customerName'], 'requesterId', 'requestType', 'status', 'reason',
        'decisionNote', 'reviewedBy', 'reviewedAt', 'completedAt', 'lastExportedAt', 'createdAt'],
      include: [{ model: Customer, as: 'customer', attributes: [], required: true }],
      order: [['createdAt', 'DESC'], ['id', 'ASC']], limit: params.limit, offset: params.offset, raw: true, transaction
    });
  }
  async offsetCustomerPrivacyRequests(params = {}, transaction = undefined) {
    return [{ total: await CustomerPrivacyRequest.count({ transaction }) }];
  }
  offsetCustomerPrivacyRequests2(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.findAll({ attributes: ['id', 'requestType', 'status', 'reason', 'decisionNote', 'reviewedAt', 'completedAt', 'lastExportedAt', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC'], ['id', 'ASC']], limit: params.limit, offset: params.offset, raw: true, transaction });
  }
  async offsetCustomerPrivacyRequests3(params = {}, transaction = undefined) {
    return [{ total: await CustomerPrivacyRequest.count({ where: { customerId: params.customerId }, transaction }) }];
  }
  reviewRequest(params = {}, transaction = undefined) {
    return updateReturning(CustomerPrivacyRequest, { status: params.status, decisionNote: params.note, reviewedBy: params.reviewerId, reviewedAt: fn('now') }, { where: { id: params.id, status: 'submitted' }, transaction }, ['id', 'requestType', 'status', 'decisionNote', 'reviewedAt']);
  }
  completeRequest(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.findAll({ attributes: ['id', 'customerId', 'requesterId', 'requestType', 'status'], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  statementCustomers(params = {}, transaction = undefined) {
    return Customer.findAll({ attributes: ['storeCreditBalance', 'loyaltyPoints'], where: { id: params.customerId }, lock: true, raw: true, transaction });
  }
  /** Number of unpaid receivables of the customer, as `[{ total }]`. */
  async statementAccountingOpenItems(params = {}, transaction = undefined) {
    const total = await AccountingOpenItem.count({
      where: { customerId: params.customerId, kind: 'receivable', status: { [Op.ne]: 'paid' } }, transaction
    });
    return [{ total }];
  }
  statementUpdateCustomers(params = {}, transaction = undefined) {
    return Customer.update({ name: 'Pelanggan teranonimkan', phone: null, email: null, address: null, notes: null, customerCode: null, customerType: null, companyName: null, latitude: null, longitude: null, imageUrl: null, npwp: null, nik: null, nitku: null, npwpHash: null, nikHash: null, taxName: null, taxAddress: null, isPkp: false, active: false }, { where: { id: params.customerId }, transaction });
  }
  /** Anonymises the requester's account and bumps auth_version so existing sessions stop working. */
  async statementUpdateUsers(params = {}, transaction = undefined) {
    const where = { id: params.requesterId };
    const [rowCount] = await User.update({ name: 'Pelanggan teranonimkan', email: params.anonymizedEmail, phone: null, active: false }, { where, transaction });
    await User.increment('authVersion', { by: 1, where, transaction });
    return writeResult(rowCount);
  }
  statementUpdateSales(params = {}, transaction = undefined) {
    return Sale.update({ customerEmail: null, customerPhone: null }, { where: { customerId: params.customerId }, silent: true, transaction });
  }
  statementUpdateSupportTickets(params = {}, transaction = undefined) {
    return SupportTicket.update({ subject: redactedByRequest }, { where: { requesterId: params.requesterId }, transaction });
  }
  /** Redacts the messages of every ticket the requester opened. */
  async statementUpdateSupportTicketMessages(params = {}, transaction = undefined) {
    const tickets = await SupportTicket.findAll({ attributes: ['id'], where: { requesterId: params.requesterId }, raw: true, transaction });
    if (!tickets.length) return writeResult(0);
    const [rowCount] = await SupportTicketMessage.update({ message: redactedByRequest }, {
      where: { ticketId: { [Op.in]: tickets.map((ticket) => ticket.id) } }, transaction
    });
    return writeResult(rowCount);
  }
  statementUpdateProductWarrantyClaims(params = {}, transaction = undefined) {
    return ProductWarrantyClaim.update({ issueDescription: redactedByRequest, resolutionNotes: null }, { where: { customerId: params.customerId }, transaction });
  }
  statementUpdatePosGiftCards(params = {}, transaction = undefined) {
    return PosGiftCard.update({ customerId: null }, { where: { customerId: params.customerId }, transaction });
  }
  statementDeleteCustomerOrderSchedules(params = {}, transaction = undefined) {
    return CustomerOrderSchedule.destroy({ where: { customerId: params.customerId }, transaction });
  }
  /** Marks the request completed; the reviewer is recorded only when none was recorded at review time. */
  statementUpdateCustomerPrivacyRequests(params = {}, transaction = undefined) {
    return updateReturning(CustomerPrivacyRequest, {
      status: 'completed', reviewedBy: fn('COALESCE', col('reviewed_by'), params.reviewerId), completedAt: fn('now')
    }, { where: { id: params.id }, transaction }, ['id', 'requestType', 'status', 'completedAt']);
  }
  exportCustomerDataCustomerPrivacyRequests(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.findAll({ attributes: ['id'], where: { id: params.requestId, customerId: params.customerId, requestType: 'access', status: { [Op.in]: ['approved', 'completed'] } }, raw: true, transaction });
  }
  async exportCustomerDataCustomers(params = {}, transaction = undefined) {
    // raw rows bypass the model getters, so decrypt the tax identity explicitly for the customer's own export.
    const rows = await Customer.findAll({ attributes: ['id', 'name', 'phone', 'email', 'address', 'customerCode', 'customerType', 'companyName', 'npwp', 'nik', 'nitku', 'taxName', 'taxAddress', 'isPkp', 'createdAt', 'updatedAt'], where: { id: params.customerId }, raw: true, transaction });
    return rows.map(decryptTaxIdentity);
  }
  exportCustomerDataCustomerAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.findAll({ attributes: ['label', 'recipientName', 'phone', 'address', 'city', 'province', 'postalCode', 'notes', 'isDefault', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataSales(params = {}, transaction = undefined) {
    return Sale.findAll({ attributes: ['id', 'createdAt', 'channel', 'total', 'status', 'paymentMethod'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataSaleItems(params = {}, transaction = undefined) {
    return SaleItem.findAll({
      attributes: ['saleId', 'productName', 'sku', 'unitPrice', 'quantity', 'lineTotal'],
      include: [{ model: Sale, attributes: [], required: true, where: { customerId: params.customerId } }],
      order: [['createdAt', 'ASC']], raw: true, transaction
    });
  }
  exportCustomerDataSaleReturns(params = {}, transaction = undefined) {
    return SaleReturn.findAll({
      attributes: ['id', 'createdAt', 'refundAmount', 'reason'],
      include: [{ model: Sale, as: 'sale', attributes: [], required: true, where: { customerId: params.customerId } }],
      order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  exportCustomerDataLoyaltyTransactions(params = {}, transaction = undefined) {
    return LoyaltyTransaction.findAll({ attributes: ['transactionType', 'points', 'description', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataCustomerStoreCreditTransactions(params = {}, transaction = undefined) {
    return CustomerStoreCreditTransaction.findAll({ attributes: ['transactionType', 'amount', 'balanceAfter', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataCustomerReturnRequests(params = {}, transaction = undefined) {
    return CustomerReturnRequest.findAll({ attributes: ['id', 'requestData', 'status', 'decisionNote', 'decisionAt', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataProductWarrantyClaims(params = {}, transaction = undefined) {
    return ProductWarrantyClaim.findAll({ attributes: ['id', 'saleId', 'quantity', 'issueDescription', 'status', 'resolutionNotes', 'createdAt', 'resolvedAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataLoyaltyRewardRedemptions(params = {}, transaction = undefined) {
    return LoyaltyRewardRedemption.findAll({
      attributes: ['id', 'status', 'fulfilledAt', 'createdAt', [col('reward.name'), 'rewardName'], [col('loyaltyTransaction.points'), 'points']],
      include: [
        { model: LoyaltyReward, as: 'reward', attributes: [], required: true },
        { model: LoyaltyTransaction, as: 'loyaltyTransaction', attributes: [], required: true }
      ],
      where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction
    });
  }
  exportCustomerDataPosGiftCards(params = {}, transaction = undefined) {
    return PosGiftCard.findAll({ attributes: ['id', 'lastFour', 'initialBalance', 'balance', 'expiresAt', 'status', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataCustomerOrderSchedules(params = {}, transaction = undefined) {
    return CustomerOrderSchedule.findAll({ attributes: ['id', 'name', 'frequency', 'intervalCount', 'anchorDay', 'items', 'active', 'nextRunAt', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataCustomerOrderDrafts(params = {}, transaction = undefined) {
    return CustomerOrderDraft.findAll({ attributes: ['id', 'scheduledFor', 'items', 'status', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataSupportTickets(params = {}, transaction = undefined) {
    return SupportTicket.findAll({ attributes: ['id', 'subject', 'status', 'createdAt', 'updatedAt'], where: { requesterId: params.userId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  exportCustomerDataSupportTicketMessages(params = {}, transaction = undefined) {
    return SupportTicketMessage.findAll({
      attributes: ['ticketId', 'message', 'createdAt'],
      include: [{ model: SupportTicket, as: 'ticket', attributes: [], required: true, where: { requesterId: params.userId } }],
      order: [['createdAt', 'ASC']], raw: true, transaction
    });
  }
  exportCustomerDataCustomerPrivacyRequests2(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.findAll({ attributes: ['requestType', 'status', 'reason', 'decisionNote', 'reviewedAt', 'completedAt', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
  }
  /**
   * Each marketing preference with every consent change of its channel (one row per change, or one row with null
   * change fields when there is none), latest change first.
   */
  async exportCustomerDataCustomerMarketingPreferences(params = {}, transaction = undefined) {
    const preferences = await CustomerMarketingPreference.findAll({
      attributes: ['channel', 'consent', 'source', 'changedAt'], where: { customerId: params.customerId }, raw: true, transaction
    });
    if (!preferences.length) return [];
    const events = await CustomerMarketingConsentEvent.findAll({
      attributes: ['channel', 'previousConsent', 'newConsent', 'createdAt'],
      where: { customerId: params.customerId, channel: { [Op.in]: preferences.map((preference) => preference.channel) } },
      order: [['createdAt', 'DESC']], raw: true, transaction
    });
    const rows = [];
    for (const event of events) {
      const preference = preferences.find((candidate) => candidate.channel === event.channel);
      rows.push({ ...preference, previousConsent: event.previousConsent, newConsent: event.newConsent, consentChangedAt: event.createdAt });
    }
    for (const preference of preferences) {
      if (!events.some((event) => event.channel === preference.channel)) {
        rows.push({ ...preference, previousConsent: null, newConsent: null, consentChangedAt: null });
      }
    }
    return rows;
  }
  exportCustomerDataUpdateCustomerPrivacyRequests(params = {}, transaction = undefined) {
    return CustomerPrivacyRequest.update({ lastExportedAt: fn('now') }, { where: { id: params.requestId }, transaction });
  }
  listRetentionPolicies(params = {}, transaction = undefined) {
    return CustomerPrivacyRetentionPolicy.findAll({ attributes: ['dataCategory', 'retentionDays', 'legalBasis', 'enabled', 'updatedAt'], order: [['dataCategory', 'ASC']], raw: true, transaction });
  }
  listRetentionCandidatesCustomerPrivacyRetentionPolicies(params = {}, transaction = undefined) {
    return CustomerPrivacyRetentionPolicy.findAll({ attributes: ['dataCategory', 'retentionDays'], where: { enabled: true }, raw: true, transaction });
  }
  /**
   * Active customers whose last finished sale (or, without sales, last profile update) is older than the retention
   * period, with no store credit, loyalty points or unpaid receivables; longest inactive first.
   */
  async listRetentionCandidatesCustomers(params = {}, transaction = undefined) {
    const openReceivables = await AccountingOpenItem.findAll({
      attributes: [[fn('DISTINCT', col('customer_id')), 'customerId']],
      where: { kind: 'receivable', status: { [Op.ne]: 'paid' }, customerId: { [Op.ne]: null } }, raw: true, transaction
    });
    const lastActivity = fn('COALESCE', fn('MAX', col('Sales.created_at')), col('Customer.updated_at'));
    const where = { active: true, storeCreditBalance: 0, loyaltyPoints: 0 };
    if (openReceivables.length) where.id = { [Op.notIn]: openReceivables.map((row) => row.customerId) };
    return Customer.findAll({
      attributes: ['id', 'name', 'email', 'phone', ['updated_at', 'lastProfileUpdate'], [fn('MAX', col('Sales.created_at')), 'lastSaleAt']],
      include: [{ model: Sale, attributes: [], required: false, where: { status: 'done' } }],
      where,
      group: [col('Customer.id')],
      having: sqlWhere(lastActivity, Op.lt, retentionCutoff(params.retentionDays)),
      order: [[lastActivity, 'ASC']],
      limit: params.limit, subQuery: false, raw: true, transaction
    });
  }
  /** Resolved or closed tickets inactive past the retention period and not yet redacted, oldest first. */
  async listRetentionCandidatesSupportTicketMessages(params = {}, transaction = undefined) {
    const tickets = await SupportTicket.findAll({
      attributes: ['id', 'subject', 'status', ['updated_at', 'lastActivity'], 'requesterId'],
      where: {
        status: { [Op.in]: ['resolved', 'closed'] },
        updatedAt: { [Op.lt]: retentionCutoff(params.retentionDays) },
        subject: { [Op.ne]: '[redacted per retention policy]' }
      },
      order: [['updatedAt', 'ASC']], limit: params.limit, raw: true, transaction
    });
    if (!tickets.length) return [];
    const counts = await SupportTicketMessage.findAll({
      attributes: ['ticketId', [fn('COUNT', col('id')), 'messageCount']],
      where: { ticketId: { [Op.in]: tickets.map((ticket) => ticket.id) } }, group: [col('ticket_id')], raw: true, transaction
    });
    const countByTicket = new Map(counts.map((row) => [row.ticketId, Number(row.messageCount)]));
    return tickets.map((ticket) => ({ ...ticket, messageCount: countByTicket.get(ticket.id) ?? 0 }));
  }
  redactExpiredSupportTicket(params = {}, transaction = undefined) {
    return CustomerPrivacyRetentionPolicy.findAll({ attributes: ['retentionDays'], where: { dataCategory: 'support_content', enabled: true }, raw: true, transaction });
  }
  statementSupportTickets(params = {}, transaction = undefined) {
    return SupportTicket.findAll({ attributes: ['id', 'status', ['updated_at', 'lastActivity']], where: { id: params.id }, lock: true, raw: true, transaction });
  }
  /** Whether `lastActivity` is older than the retention period, as `[{ eligible }]`. */
  async statementQuery(params = {}) {
    return [{ eligible: new Date(params.lastActivity) < retentionCutoff(params.retentionDays) }];
  }
  statementUpdateSupportTickets2(params = {}, transaction = undefined) {
    return SupportTicket.update({ subject: '[redacted per retention policy]' }, { where: { id: params.id }, transaction });
  }
  statementUpdateSupportTicketMessages2(params = {}, transaction = undefined) {
    return SupportTicketMessage.update({ message: '[redacted per retention policy]' }, { where: { ticketId: params.id }, transaction });
  }
  statementInsertCustomerPrivacyRetentionActions(params = {}, transaction = undefined) {
    return insertReturning(CustomerPrivacyRetentionAction, { id: params.actionId, dataCategory: 'support_content', targetId: params.targetId, action: 'redact_ticket_content', reason: params.reason, reviewedBy: params.reviewerId }, { transaction }, ['id']);
  }
  statementInsertCustomerPrivacyRetentionPolicies(params = {}, transaction = undefined) {
    return upsertReturning(CustomerPrivacyRetentionPolicy, {
      dataCategory: params.dataCategory, retentionDays: params.retentionDays, legalBasis: params.legalBasis,
      enabled: params.enabled, updatedBy: params.updatedBy
    }, ['dataCategory'], ['retentionDays', 'legalBasis', 'enabled', 'updatedBy'], { transaction },
    ['dataCategory', 'retentionDays', 'legalBasis', 'enabled', 'updatedAt']);
  }
}
