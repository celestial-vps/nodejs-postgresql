import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';
import { Customer, PosGiftCard, PosGiftCardTransaction } from '../config/models.js';
import { postGiftCardIssueJournal } from './accounting-service.js';
import { AppError } from '../utils/errors.js';
import { fromCents, toCents } from '../utils/money.js';

const hashCode = (code) => createHash('sha256').update(code).digest('hex');
const plain = (value) => value?.get ? value.get({ plain: true }) : value;

function publicGiftCard(card) {
  const { codeHash, ...safeCard } = plain(card);
  return safeCard;
}

export function createGiftCardService({
  db = sequelize,
  giftCardModel = PosGiftCard,
  transactionModel = PosGiftCardTransaction,
  customerModel = Customer,
  accounting = { postGiftCardIssueJournal }
} = {}) {
  return {
    async issue({ amount, expiresAt, customerId, paymentMethod, createdBy }) {
      const code = randomBytes(20).toString('hex').toUpperCase();
      const balance = fromCents(toCents(String(amount)));
      return db.transaction(async (transaction) => {
        if (customerId) {
          const customer = await customerModel.findByPk(customerId, { transaction, lock: transaction.LOCK.UPDATE });
          if (!customer?.active) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer aktif tidak ditemukan');
        }
        const card = await giftCardModel.create({
          id: randomUUID(),
          codeHash: hashCode(code),
          lastFour: code.slice(-4),
          initialBalance: balance,
          balance,
          customerId: customerId ?? null,
          expiresAt: expiresAt ?? null,
          status: 'active',
          createdBy
        }, { transaction });
        await transactionModel.create({
          id: randomUUID(),
          giftCardId: card.id,
          transactionType: 'issue',
          amount: balance,
          balanceAfter: balance,
          saleId: null,
          createdBy,
          createdAt: new Date()
        }, { transaction });
        await accounting.postGiftCardIssueJournal({
          giftCardId: card.id,
          amount: balance,
          paymentMethod,
          createdBy
        }, transaction);
        return { ...publicGiftCard(card), code };
      });
    },

    async lookup(code) {
      const card = await giftCardModel.findOne({
        where: { codeHash: hashCode(code.toUpperCase()) },
      });
      if (!card) throw new AppError(404, 'GIFT_CARD_NOT_FOUND', 'Gift card tidak ditemukan');
      const cardData = plain(card);
      if (cardData.status !== 'active' || Number(cardData.balance) <= 0 ||
          (cardData.expiresAt && new Date(cardData.expiresAt) <= new Date())) {
        throw new AppError(409, 'GIFT_CARD_UNAVAILABLE', 'Gift card tidak aktif atau sudah kedaluwarsa');
      }
      const { id, lastFour, balance, expiresAt, status } = publicGiftCard(cardData);
      return { id, lastFour, balance, expiresAt, status };
    },

    async list({ page = 1, limit = 20 } = {}) {
      const result = await giftCardModel.findAndCountAll({
        attributes: { exclude: ['codeHash'] },
        order: [['createdAt', 'DESC']],
        limit,
        offset: (page - 1) * limit
      });
      return {
        data: result.rows.map(publicGiftCard),
        pagination: { page, limit, total: result.count }
      };
    },

    async getHistory(id) {
      const card = await giftCardModel.findByPk(id, {
        attributes: { exclude: ['codeHash'] },
        include: [{
          model: transactionModel,
          as: 'transactions',
          attributes: ['id', 'transactionType', 'amount', 'balanceAfter', 'saleId', 'saleReturnId', 'createdAt'],
          separate: true,
          order: [['createdAt', 'DESC']]
        }]
      });
      if (!card) throw new AppError(404, 'GIFT_CARD_NOT_FOUND', 'Gift card tidak ditemukan');
      return publicGiftCard(card);
    }
  };
}

export const giftCardService = createGiftCardService();
