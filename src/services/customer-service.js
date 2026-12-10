import { sequelize } from '../config/database.js';
import { customerCreateMapper, customerUpdateMapper } from '../mappers/customer-mapper.js';
import { CustomerRepository } from '../repositories/customer-repository.js';
import { CustomerStoreCreditTransaction, LoyaltyTransaction } from '../config/models.js';
import { AppError } from '../utils/errors.js';
import { createEntityImageService } from './entity-image-service.js';
import { QueryTypes } from 'sequelize';
import { randomUUID } from 'node:crypto';

const repository = new CustomerRepository();
const imageService = createEntityImageService({ customerRepository: repository });

export function createCustomerService({
  customerRepository = repository,
  database = sequelize,
  storeCreditTransactionModel = CustomerStoreCreditTransaction,
  loyaltyTransactionModel = LoyaltyTransaction
} = {}) {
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
        database.query(`SELECT channel, consent, changed_at AS "changedAt"
          FROM customer_marketing_preferences WHERE customer_id = :customerId`, {
          replacements: { customerId: customer.id }, type: QueryTypes.SELECT
        }),
        database.query(`SELECT id, channel, previous_consent AS "previousConsent",
            new_consent AS "newConsent", source, created_at AS "createdAt"
          FROM customer_marketing_consent_events WHERE customer_id = :customerId
          ORDER BY created_at DESC LIMIT 50`, {
          replacements: { customerId: customer.id }, type: QueryTypes.SELECT
        })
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
      await database.transaction(async (transaction) => {
        for (const [channel, enabled] of Object.entries(input.preferences)) {
          const [current] = await database.query(`SELECT consent FROM customer_marketing_preferences
            WHERE customer_id = :customerId AND channel = :channel FOR UPDATE`, {
            replacements: { customerId: customer.id, channel }, type: QueryTypes.SELECT, transaction
          });
          const previousConsent = current?.consent ?? false;
          if (previousConsent === enabled) continue;
          await database.query(`INSERT INTO customer_marketing_preferences
              (customer_id, channel, consent, source, changed_at)
            VALUES (:customerId, :channel, :enabled, 'customer_portal', NOW())
            ON CONFLICT (customer_id, channel) DO UPDATE SET
              consent = EXCLUDED.consent, source = EXCLUDED.source, changed_at = NOW()`, {
            replacements: { customerId: customer.id, channel, enabled }, transaction
          });
          await database.query(`INSERT INTO customer_marketing_consent_events
              (customer_id, channel, previous_consent, new_consent, source, changed_by)
            VALUES (:customerId, :channel, :previousConsent, :enabled, 'customer_portal', :userId)`, {
            replacements: { customerId: customer.id, channel, previousConsent, enabled, userId }, transaction
          });
        }
      });
      return this.getMyMarketingPreferences(userId);
    },

    async listMyAddresses(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return database.query(`SELECT id, label, recipient_name AS "recipientName", phone, address,
          city, province, postal_code AS "postalCode", notes, is_default AS "isDefault",
          created_at AS "createdAt", updated_at AS "updatedAt"
        FROM customer_addresses WHERE customer_id = :customerId
        ORDER BY is_default DESC, created_at DESC`, {
        replacements: { customerId: customer.id }, type: QueryTypes.SELECT
      });
    },

    async createMyAddress(userId, input) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return database.transaction(async (transaction) => {
        await database.query('SELECT id FROM customers WHERE id = :customerId FOR UPDATE', {
          replacements: { customerId: customer.id }, transaction
        });
        const [defaultAddress] = await database.query(`SELECT id FROM customer_addresses
          WHERE customer_id = :customerId AND is_default = true LIMIT 1`, {
          replacements: { customerId: customer.id }, type: QueryTypes.SELECT, transaction
        });
        if (input.isDefault) await database.query(
          'UPDATE customer_addresses SET is_default = false, updated_at = NOW() WHERE customer_id = :customerId',
          { replacements: { customerId: customer.id }, transaction }
        );
        const [address] = await database.query(`INSERT INTO customer_addresses
            (id, customer_id, label, recipient_name, phone, address, city, province, postal_code, notes, is_default)
          VALUES (:id, :customerId, :label, :recipientName, :phone, :address, :city,
            :province, :postalCode, :notes, :isDefault)
          RETURNING id, label, recipient_name AS "recipientName", phone, address, city,
            province, postal_code AS "postalCode", notes, is_default AS "isDefault",
            created_at AS "createdAt", updated_at AS "updatedAt"`, {
          replacements: { id: randomUUID(), customerId: customer.id, ...input,
            isDefault: input.isDefault || !defaultAddress },
          type: QueryTypes.SELECT, transaction
        });
        return address;
      });
    },

    async updateMyAddress(userId, id, input) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const columns = {
        label: 'label', recipientName: 'recipient_name', phone: 'phone', address: 'address',
        city: 'city', province: 'province', postalCode: 'postal_code', notes: 'notes', isDefault: 'is_default'
      };
      return database.transaction(async (transaction) => {
        await database.query('SELECT id FROM customers WHERE id = :customerId FOR UPDATE', {
          replacements: { customerId: customer.id }, transaction
        });
        const [existing] = await database.query(`SELECT id FROM customer_addresses
          WHERE id = :id AND customer_id = :customerId FOR UPDATE`, {
          replacements: { id, customerId: customer.id }, type: QueryTypes.SELECT, transaction
        });
        if (!existing) throw new AppError(404, 'CUSTOMER_ADDRESS_NOT_FOUND', 'Alamat pelanggan tidak ditemukan');
        if (input.isDefault) await database.query(
          'UPDATE customer_addresses SET is_default = false, updated_at = NOW() WHERE customer_id = :customerId',
          { replacements: { customerId: customer.id }, transaction }
        );
        const replacements = { id, customerId: customer.id };
        const assignments = Object.entries(input).map(([key, value], index) => {
          const replacement = `value${index}`;
          replacements[replacement] = value;
          return `${columns[key]} = :${replacement}`;
        });
        const [address] = await database.query(`UPDATE customer_addresses SET ${assignments.join(', ')}, updated_at = NOW()
          WHERE id = :id AND customer_id = :customerId
          RETURNING id, label, recipient_name AS "recipientName", phone, address, city,
            province, postal_code AS "postalCode", notes, is_default AS "isDefault",
            created_at AS "createdAt", updated_at AS "updatedAt"`, {
          replacements, type: QueryTypes.SELECT, transaction
        });
        return address;
      });
    },

    async deleteMyAddress(userId, id) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      return database.transaction(async (transaction) => {
        await database.query('SELECT id FROM customers WHERE id = :customerId FOR UPDATE', {
          replacements: { customerId: customer.id }, transaction
        });
        const [deleted] = await database.query(`DELETE FROM customer_addresses
          WHERE id = :id AND customer_id = :customerId
          RETURNING id, is_default AS "isDefault"`, {
          replacements: { id, customerId: customer.id }, type: QueryTypes.SELECT, transaction
        });
        if (!deleted) throw new AppError(404, 'CUSTOMER_ADDRESS_NOT_FOUND', 'Alamat pelanggan tidak ditemukan');
        if (deleted.isDefault) await database.query(`UPDATE customer_addresses SET is_default = true, updated_at = NOW()
          WHERE id = (SELECT id FROM customer_addresses WHERE customer_id = :customerId
            ORDER BY created_at DESC LIMIT 1)`, { replacements: { customerId: customer.id }, transaction });
        return { deleted: true };
      });
    },

    async getMyStoreCreditHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await storeCreditTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'amount', 'balanceAfter', 'saleId', 'saleReturnId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
      return {
        balance: customer.storeCreditBalance ?? '0.00',
        transactions
      };
    },

    async getMyLoyaltyHistory(userId) {
      const customer = await customerRepository.findByAccountId(userId);
      if (!customer) throw new AppError(404, 'CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found');
      const transactions = await loyaltyTransactionModel.findAll({
        where: { customerId: customer.id },
        attributes: ['id', 'transactionType', 'points', 'description', 'saleId', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 100
      });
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
      const customer = await database.transaction(async (transaction) => {
        if (!(await customerRepository.findActiveSalesman(values.salesmanId, transaction))) {
          throw new AppError(400, 'INVALID_SALESMAN', 'Assigned user must be an active salesman');
        }
        return customerRepository.create(values, transaction);
      });
      return customerRepository.findById(customer.id);
    },

    async update(id, input) {
      const values = customerUpdateMapper(input);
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
