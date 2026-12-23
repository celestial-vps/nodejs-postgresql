import { customerCreateMapper, customerUpdateMapper } from '../mappers/customer-mapper.js';
import { assertTaxIdentity, TAX_IDENTITY_FIELDS } from '../utils/tax-identity.js';
import { CustomerRepository } from '../repositories/customer-repository.js';
import { AppError } from '../utils/errors.js';
import { createEntityImageService } from './entity-image-service.js';
import { randomUUID } from 'node:crypto';
import { CustomerSqlRepository } from '../repositories/customer-sql-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { CustomerDataRepository } from '../repositories/customer-data-repository.js';
const dataRepository = new CustomerDataRepository();

const repository = new CustomerRepository();
const imageService = createEntityImageService({ customerRepository: repository });

export function createCustomerService({
  customerRepository = repository,
  database,
  storeCreditTransactionModel = CustomerDataRepository.models.CustomerStoreCreditTransaction,
  loyaltyTransactionModel = CustomerDataRepository.models.LoyaltyTransaction
} = {}) {
  const databaseTransactions = new TransactionManager(database);
  const sqlRepository = new CustomerSqlRepository(database);
  return {
    async getMyProfile(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return customer;
    },

    async getMyMarketingPreferences(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const [preferences, history] = await Promise.all([
        sqlRepository.getMyMarketingPreferencesCustomerMarketingPreferences({ customerId: customer.id }),
        sqlRepository.getMyMarketingPreferencesCustomerMarketingConsentEvents({ customerId: customer.id })
      ]);
      const values = Object.fromEntries(preferences.map((row) => [row.channel, {
        enabled: row.consent,
        changedAt: row.changedAt
      }]));
      return {
        preferences: Object.fromEntries(['email', 'sms', 'whatsapp'].map((channel) => [
          channel, values[channel] ?? { enabled: false, changedAt: null }
        ])),
        history
      };
    },

    async updateMyMarketingPreferences(userId, input) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      if (input.preferences.email && !customer.email) {
        throw new AppError(409, 'MARKETING_EMAIL_REQUIRED', 'Tambahkan email di profil sebelum mengaktifkan pesan pemasaran email');
      }
      if ((input.preferences.sms || input.preferences.whatsapp) && !customer.phone) {
        throw new AppError(409, 'MARKETING_PHONE_REQUIRED', 'Tambahkan nomor telepon di profil sebelum mengaktifkan SMS atau WhatsApp');
      }
      await databaseTransactions.run(async (transaction) => {
        for (const [channel, enabled] of Object.entries(input.preferences)) {
          const [current] = await sqlRepository.statementCustomerMarketingPreferences({ customerId: customer.id, channel }, transaction);
          const previousConsent = current?.consent ?? false;
          if (previousConsent === enabled) continue;
          await sqlRepository.statementInsertCustomerMarketingPreferences({ customerId: customer.id, channel, enabled }, transaction);
          await sqlRepository.statementInsertCustomerMarketingConsentEvents({ customerId: customer.id, channel, previousConsent, enabled, userId }, transaction);
        }
      });
      return this.getMyMarketingPreferences(userId);
    },

    async listMyAddresses(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return sqlRepository.listMyAddresses({ customerId: customer.id });
    },

    async createMyAddress(userId, input) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return databaseTransactions.run(async (transaction) => {
        await sqlRepository.createMyAddressCustomers({ customerId: customer.id }, transaction);
        const [defaultAddress] = await sqlRepository.createMyAddressCustomerAddresses({ customerId: customer.id }, transaction);
        if (input.isDefault) await sqlRepository.createMyAddressUpdateCustomerAddresses({ customerId: customer.id }, transaction);
        const [address] = await sqlRepository.createMyAddressInsertCustomerAddresses({ id: randomUUID(), customerId: customer.id, ...input,
            isDefault: input.isDefault || !defaultAddress }, transaction);
        return address;
      });
    },

    async updateMyAddress(userId, id, input) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const editable = new Set(['label', 'recipientName', 'phone', 'address', 'city', 'province', 'postalCode', 'notes', 'isDefault']);
      const values = Object.fromEntries(Object.entries(input).filter(([key]) => editable.has(key)));
      return databaseTransactions.run(async (transaction) => {
        await sqlRepository.updateMyAddressCustomers({ customerId: customer.id }, transaction);
        const [existing] = await sqlRepository.updateMyAddressCustomerAddresses({ id, customerId: customer.id }, transaction);
        if (!existing) throw new AppError(404, 'CUSTOMER_ADDRESS_NOT_FOUND', 'Alamat pelanggan tidak ditemukan');
        if (input.isDefault) await sqlRepository.updateMyAddressUpdateCustomerAddresses({ customerId: customer.id }, transaction);
        const [address] = await sqlRepository.updateMyAddress(values, { id, customerId: customer.id }, transaction);
        return address;
      });
    },

    async deleteMyAddress(userId, id) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return databaseTransactions.run(async (transaction) => {
        await sqlRepository.deleteMyAddressCustomers({ customerId: customer.id }, transaction);
        const [deleted] = await sqlRepository.deleteMyAddressDeleteCustomerAddresses({ id, customerId: customer.id }, transaction);
        if (!deleted) throw new AppError(404, 'CUSTOMER_ADDRESS_NOT_FOUND', 'Alamat pelanggan tidak ditemukan');
        if (deleted.isDefault) await sqlRepository.deleteMyAddressUpdateCustomerAddresses({ customerId: customer.id }, transaction);
        return { deleted: true };
      });
    },

    async getMyStoreCreditHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await dataRepository.getMyStoreCreditHistoryCustomerStoreCreditTransactionFindAll(storeCreditTransactionModel, customer);
      return {
        balance: customer.storeCreditBalance ?? '0.00',
        transactions
      };
    },

    async getMyLoyaltyHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await dataRepository.getMyLoyaltyHistoryLoyaltyTransactionFindAll(loyaltyTransactionModel, customer);
      return {
        balance: customer.loyaltyPoints ?? 0,
        membershipTier: customer.membershipTier ?? 'standard',
        transactions
      };
    },

    list(query, requester) {
      return customerRepository.findPage(query, requester);
    },

    async create(input) {
      const values = customerCreateMapper(input);
      assertTaxIdentity(values);
      const customer = await databaseTransactions.run(async (transaction) => {
        if (!(await customerRepository.findActiveSalesman(values.salesmanId, transaction))) {
          throw new AppError(400, 'INVALID_SALESMAN', 'Assigned user must be an active salesman');
        }
        return customerRepository.create(values, transaction);
      });
      return customerRepository.findById(customer.id);
    },

    async update(id, input) {
      const values = customerUpdateMapper(input);
      if (TAX_IDENTITY_FIELDS.some((field) => Object.hasOwn(values, field))) {
        const current = await customerRepository.findById(id);
        if (!current) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Customer record not found');
        assertTaxIdentity(values, typeof current.get === 'function' ? current.get({ plain: true }) : current);
      }
      if (Object.hasOwn(values, 'salesmanId')) {
        const salesman = await customerRepository.findActiveSalesman(values.salesmanId);
        if (!salesman) {
          throw new AppError(400, 'INVALID_SALESMAN', 'Assigned user must be an active salesman');
        }
      }
      const customer = await customerRepository.update(id, values);
      if (!customer) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Customer record not found');
      return customer;
    },

    async deactivate(id) {
      const customer = await customerRepository.deactivate(id);
      if (!customer) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Customer record not found');
      return customer;
    },

    replaceImage(id, file) {
      return imageService.replaceCustomerImage(id, file);
    },

    removeImage(id) {
      return imageService.removeCustomerImage(id);
    }
  };
}

export const customerService = createCustomerService();
