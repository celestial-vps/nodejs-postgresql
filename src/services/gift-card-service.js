import { createHash, randomBytes } from 'node:crypto';
import { postGiftCardIssueJournal } from './accounting-service.js';
import { AppError } from '../utils/errors.js';
import { fromCents, toCents } from '../utils/money.js';
import { TransactionManager } from '../repositories/transaction-manager.js';
import { GiftCardDataRepository } from '../repositories/gift-card-data-repository.js';
const dataRepository = new GiftCardDataRepository();

const hashCode = (code) => createHash('sha256').update(code).digest('hex');
const plain = (value) => value?.get ? value.get({ plain: true }) : value;

function publicGiftCard(card) {
  const { codeHash, ...safeCard } = plain(card);
  return safeCard;
}

export function createGiftCardService({
  db,
  giftCardModel = GiftCardDataRepository.models.PosGiftCard,
  transactionModel = GiftCardDataRepository.models.PosGiftCardTransaction,
  customerModel = GiftCardDataRepository.models.Customer,
  accounting = { postGiftCardIssueJournal }
} = {}) {
  const transactionManager = new TransactionManager(db);
  return {
    async issue({ amount, expiresAt, customerId, paymentMethod, createdBy }) {
      const code = randomBytes(20).toString('hex').toUpperCase();
      const balance = fromCents(toCents(String(amount)));
      return transactionManager.run(async (transaction) => {
        if (customerId) {
          const customer = await dataRepository.issueCustomerFindByPk(customerModel, customerId, transaction);
          if (!customer?.active) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer aktif tidak ditemukan');
        }
        const card = await dataRepository.issuePosGiftCardCreate(giftCardModel, hashCode, code, balance, customerId, expiresAt, createdBy, transaction);
        await dataRepository.issuePosGiftCardTransactionCreate(transactionModel, card, balance, createdBy, transaction);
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
      const card = await dataRepository.lookupPosGiftCardFindOne(giftCardModel, hashCode, code);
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
      const result = await dataRepository.listPosGiftCardFindAndCountAll(giftCardModel, limit, page);
      return {
        data: result.rows.map(publicGiftCard),
        pagination: { page, limit, total: result.count }
      };
    },

    async getHistory(id) {
      const card = await dataRepository.getHistoryPosGiftCardFindByPk(giftCardModel, id, transactionModel);
      if (!card) throw new AppError(404, 'GIFT_CARD_NOT_FOUND', 'Gift card tidak ditemukan');
      return publicGiftCard(card);
    }
  };
}

export const giftCardService = createGiftCardService();
