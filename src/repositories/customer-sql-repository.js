import { fn } from 'sequelize';
import { sequelize } from '../config/database.js';
import { Customer, CustomerMarketingPreference, CustomerMarketingConsentEvent, CustomerAddress } from '../config/models.js';
import { insertReturning, updateReturning } from './model-rows.js';

const addressAttributes = ['id', 'label', 'recipientName', 'phone', 'address', 'city', 'province', 'postalCode', 'notes',
  'isDefault', 'createdAt', 'updatedAt'];

/**
 * Data access of customer-service.js (marketing consent and the customer's own address book).
 * Methods are named after the service method that uses them.
 */
export class CustomerSqlRepository {
  constructor(db = sequelize) {
    this.db = db;
  }
  getMyMarketingPreferencesCustomerMarketingPreferences(params = {}, transaction = undefined) {
    return CustomerMarketingPreference.findAll({ attributes: ['channel', 'consent', 'changedAt'], where: { customerId: params.customerId }, raw: true, transaction });
  }
  getMyMarketingPreferencesCustomerMarketingConsentEvents(params = {}, transaction = undefined) {
    return CustomerMarketingConsentEvent.findAll({ attributes: ['id', 'channel', 'previousConsent', 'newConsent', 'source', 'createdAt'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], limit: 50, raw: true, transaction });
  }
  statementCustomerMarketingPreferences(params = {}, transaction = undefined) {
    return CustomerMarketingPreference.findAll({ attributes: ['consent'], where: { customerId: params.customerId, channel: params.channel }, lock: true, raw: true, transaction });
  }
  /** One preference row per customer and channel (composite primary key), created or overwritten. */
  statementInsertCustomerMarketingPreferences(params = {}, transaction = undefined) {
    return CustomerMarketingPreference.upsert({
      customerId: params.customerId, channel: params.channel, consent: params.enabled,
      source: 'customer_portal', changedAt: fn('now')
    }, { transaction });
  }
  statementInsertCustomerMarketingConsentEvents(params = {}, transaction = undefined) {
    return CustomerMarketingConsentEvent.create({ customerId: params.customerId, channel: params.channel, previousConsent: params.previousConsent, newConsent: params.enabled, source: 'customer_portal', changedBy: params.userId }, { transaction });
  }
  listMyAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.findAll({ attributes: addressAttributes, where: { customerId: params.customerId }, order: [['isDefault', 'DESC'], ['createdAt', 'DESC']], raw: true, transaction });
  }
  /** Locks the customer row so concurrent address changes for one customer run one after another. */
  lockCustomer(params = {}, transaction = undefined) {
    return Customer.findAll({ attributes: ['id'], where: { id: params.customerId }, lock: true, raw: true, transaction });
  }
  createMyAddressCustomers(params = {}, transaction = undefined) {
    return this.lockCustomer(params, transaction);
  }
  createMyAddressCustomerAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.findAll({ attributes: ['id'], where: { customerId: params.customerId, isDefault: true }, limit: 1, raw: true, transaction });
  }
  createMyAddressUpdateCustomerAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.update({ isDefault: false }, { where: { customerId: params.customerId }, transaction });
  }
  createMyAddressInsertCustomerAddresses(params = {}, transaction = undefined) {
    return insertReturning(CustomerAddress, { id: params.id, customerId: params.customerId, label: params.label, recipientName: params.recipientName, phone: params.phone, address: params.address, city: params.city, province: params.province, postalCode: params.postalCode, notes: params.notes, isDefault: params.isDefault }, { transaction }, addressAttributes);
  }
  updateMyAddressCustomers(params = {}, transaction = undefined) {
    return this.lockCustomer(params, transaction);
  }
  updateMyAddressCustomerAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.findAll({ attributes: ['id'], where: { id: params.id, customerId: params.customerId }, lock: true, raw: true, transaction });
  }
  updateMyAddressUpdateCustomerAddresses(params = {}, transaction = undefined) {
    return CustomerAddress.update({ isDefault: false }, { where: { customerId: params.customerId }, transaction });
  }
  deleteMyAddressCustomers(params = {}, transaction = undefined) {
    return this.lockCustomer(params, transaction);
  }
  /** Deletes one of the customer's addresses; returns `[{ id, isDefault }]`, or `[]` when it was not theirs. */
  async deleteMyAddressDeleteCustomerAddresses(params = {}, transaction = undefined) {
    const where = { id: params.id, customerId: params.customerId };
    const address = await CustomerAddress.findOne({ attributes: ['id', 'isDefault'], where, lock: true, raw: true, transaction });
    if (!address) return [];
    await CustomerAddress.destroy({ where, transaction });
    return [address];
  }
  /** Makes the customer's newest remaining address the default one. */
  async deleteMyAddressUpdateCustomerAddresses(params = {}, transaction = undefined) {
    const newest = await CustomerAddress.findOne({ attributes: ['id'], where: { customerId: params.customerId }, order: [['createdAt', 'DESC']], raw: true, transaction });
    if (!newest) return [0];
    return CustomerAddress.update({ isDefault: true }, { where: { id: newest.id }, transaction });
  }
  /** Updates the given address attributes (already validated by the service); returns `[address]` or `[]`. */
  updateMyAddress(values, params = {}, transaction = undefined) {
    return updateReturning(CustomerAddress, values, { where: { id: params.id, customerId: params.customerId }, transaction }, addressAttributes);
  }
}
