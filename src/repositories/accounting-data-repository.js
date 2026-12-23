import { Op } from 'sequelize';
import { AccountingPeriod, AccountingAccount, AccountingJournal, AccountingJournalLine, AccountingSetting, AccountingOpenItem, Customer, Vendor, AccountingOpenItemPayment, AccountingReceivableFollowUp, Equipment, AccountingAssetSchedule, AccountingAssetDepreciation, AccountingPeriodEvent, Product, RawMaterial } from '../config/models.js';
import { randomUUID } from 'node:crypto';
/**
 * Sequelize model code of accounting-service.js, moved here unchanged. Each method evaluates one model call or
 * query condition; its parameters are the service values it reads. Methods are named after the service function using them.
 */
export class AccountingDataRepository {
  static cashFlowModelsDefaults = { AccountingAccount, AccountingOpenItem, AccountingSetting };
  rangeWhereCondition(from, to) {
    return { [Op.gte]: from, [Op.lte]: to };
  }
  getMappingsAccountingSettingFindByPk(cashFlowModels, transaction) {
    return cashFlowModels.AccountingSetting.findByPk('default', { transaction });
  }
  ensureOpenPeriodAccountingPeriodFindOne(entryDate, transaction) {
    return AccountingPeriod.findOne({
      where: {
        status: 'closed',
        startDate: { [Op.lte]: entryDate },
        endDate: { [Op.gte]: entryDate }
      },
      transaction,
      ...(transaction ? { lock: transaction.LOCK.UPDATE } : {})
    });
  }
  createEntryAccountingAccountFindAll(accountIds, transaction) {
    return AccountingAccount.findAll({
      where: { id: { [Op.in]: accountIds }, active: true },
      transaction
    });
  }
  createEntryAccountingJournalCreate(entryDate, description, sourceType, sourceId, journalBranchId, normalizedCurrency, rate, createdBy, transaction) {
    return AccountingJournal.create({
      entryDate,
      description,
      sourceType,
      sourceId,
      branchId: journalBranchId,
      currencyCode: normalizedCurrency,
      exchangeRate: rate.toFixed(8),
      createdBy
    }, { transaction });
  }
  createEntryAccountingJournalLineBulkCreate(lines, journal, fromCents, toCents, rate, transaction) {
    return AccountingJournalLine.bulkCreate(lines.map((line) => ({
      journalId: journal.id,
      accountId: line.accountId,
      description: line.description ?? null,
      debit: fromCents(line.baseDebit === undefined
        ? Math.round(toCents(line.debit) * rate)
        : toCents(line.baseDebit)),
      credit: fromCents(line.baseCredit === undefined
        ? Math.round(toCents(line.credit) * rate)
        : toCents(line.baseCredit)),
      currencyDebit: fromCents(toCents(line.debit)),
      currencyCredit: fromCents(toCents(line.credit)),
      revaluationCurrency: line.revaluationCurrency ?? null
    })), { transaction });
  }
  findActiveAccountByCodeAccountingAccountFindOne(code, transaction) {
    return AccountingAccount.findOne({ where: { code, active: true }, transaction });
  }
  findJournalAccountingJournalFindByPk(id, transaction) {
    return AccountingJournal.findByPk(id, {
      transaction,
      include: [{
        model: AccountingJournalLine,
        as: 'lines',
        include: [{ model: AccountingAccount, as: 'account' }]
      }]
    });
  }
  reportEntriesCondition(cumulative, to, rangeWhere, from) {
    return cumulative
      ? { entryDate: { [Op.lte]: to } }
      : { entryDate: rangeWhere(from, to) };
  }
  reportEntriesAccountingJournalFindAll(where) {
    return AccountingJournal.findAll({
      where,
      include: [{
        model: AccountingJournalLine,
        as: 'lines',
        include: [{ model: AccountingAccount, as: 'account' }]
      }],
      order: [['entryDate', 'ASC'], ['createdAt', 'ASC']]
    });
  }
  listAccountsAccountingAccountFindAll() {
    return AccountingAccount.findAll({ order: [['code', 'ASC']] });
  }
  createAccountAccountingAccountCreate(input) {
    return AccountingAccount.create(input);
  }
  updateAccountAccountingAccountFindByPk(id, transaction) {
    return AccountingAccount.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  updateAccountAccountingJournalLineCount(id, transaction) {
    return AccountingJournalLine.count({ where: { accountId: id }, transaction });
  }
  listJournalsAccountingJournalFindAll(rangeWhere, from, to, branchIds) {
    return AccountingJournal.findAll({
        where: {
          entryDate: rangeWhere(from, to),
          ...(Array.isArray(branchIds) ? { branchId: { [Op.in]: branchIds } } : {})
        },
        include: [{
          model: AccountingJournalLine,
          as: 'lines',
          include: [{ model: AccountingAccount, as: 'account' }]
        }],
        order: [['entryDate', 'DESC'], ['createdAt', 'DESC']]
      });
  }
  listJournalsAccountingJournalFindAll2(JOURNAL_REVERSAL_SOURCE, mapped) {
    return AccountingJournal.findAll({
        where: { sourceType: JOURNAL_REVERSAL_SOURCE, sourceId: { [Op.in]: mapped.map((entry) => entry.id) } },
        attributes: ['id', 'sourceId', 'entryDate']
      });
  }
  createJournalAccountingJournalFindByPk(id, transaction) {
    return AccountingJournal.findByPk(id, {
          transaction,
          include: [{
            model: AccountingJournalLine,
            as: 'lines',
            include: [{ model: AccountingAccount, as: 'account' }]
          }]
        });
  }
  reverseJournalAccountingJournalFindByPk2(id, transaction) {
    return AccountingJournal.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
          include: [{ model: AccountingJournalLine, as: 'lines' }]
        });
  }
  reverseJournalAccountingJournalFindOne(JOURNAL_REVERSAL_SOURCE, original, transaction) {
    return AccountingJournal.findOne({
          where: { sourceType: JOURNAL_REVERSAL_SOURCE, sourceId: original.id }, transaction
        });
  }
  createJournalDraftAccountingAccountFindAll(accountIds, transaction) {
    return AccountingAccount.findAll({
          where: { id: { [Op.in]: accountIds }, active: true }, transaction
        });
  }
  revalueForeignCurrencyCondition(input, transaction) {
    return [
          AccountingAccount.findAll({
            where: {
              id: { [Op.in]: [input.gainAccountId, input.lossAccountId] },
              active: true
            },
            transaction
          })
        ];
  }
  updateSettingsAccountingAccountFindAll(codes) {
    return AccountingAccount.findAll({ where: { code: { [Op.in]: codes }, active: true } });
  }
  updateSettingsAccountingSettingFindOrCreate(next) {
    return AccountingSetting.findOrCreate({
        where: { id: 'default' },
        defaults: { mappings: next, functionalCurrency: next.functionalCurrency }
      });
  }
  createOpeningBalanceAccountingJournalFindOne2(input, transaction) {
    return AccountingJournal.findOne({
          where: { sourceType: 'opening_balance', entryDate: input.entryDate },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createCashTransactionAccountingAccountFindByPk2(input, transaction) {
    return AccountingAccount.findByPk(input.counterpartAccountId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createExpenseAccountingAccountFindByPk3(input, transaction) {
    return AccountingAccount.findByPk(input.accountId, { transaction, lock: transaction.LOCK.UPDATE });
  }
  listOpenItemsAccountingOpenItemFindAll(kind) {
    return AccountingOpenItem.findAll({
        where: { kind },
        include: [
          { model: Customer, as: 'customer', attributes: ['name'] },
          { model: Vendor, as: 'vendor', attributes: ['name'] },
          {
            model: AccountingOpenItemPayment, as: 'payments', separate: true,
            order: [['paidAt', 'DESC']]
          },
          ...(kind === 'receivable' ? [{
            model: AccountingReceivableFollowUp, as: 'followUps', separate: true,
            order: [['contactedAt', 'DESC'], ['id', 'DESC']]
          }] : [])
        ],
        order: [['issueDate', 'DESC'], ['createdAt', 'DESC']]
      });
  }
  receivablesAgingAccountingOpenItemFindAll() {
    return AccountingOpenItem.findAll({
        where: { kind: 'receivable', status: { [Op.in]: ['open', 'partial'] } },
        attributes: ['total', 'settledAmount', 'dueDate', 'status']
      });
  }
  recordReceivableFollowUpAccountingOpenItemFindByPk(openItemId, transaction) {
    return AccountingOpenItem.findByPk(openItemId, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingOpenItem }
        });
  }
  recordReceivableFollowUpAccountingReceivableFollowUpCreate(item, input, userId, transaction) {
    return AccountingReceivableFollowUp.create({
          id: randomUUID(),
          openItemId: item.id,
          contactMethod: input.contactMethod,
          note: input.note,
          contactedAt: input.contactedAt ?? new Date(),
          nextFollowUpAt: input.nextFollowUpAt ?? null,
          reminderNotifiedAt: null,
          createdBy: userId,
          createdAt: new Date()
        }, { transaction });
  }
  createReceivableCustomerFindByPk(input, transaction) {
    return Customer.findByPk(input.customerId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  createReceivableAccountingOpenItemCreate(customer, input, addDays, fromCents, total, userId, transaction) {
    return AccountingOpenItem.create({
          kind: 'receivable',
          customerId: customer.id,
          reference: input.reference,
          description: input.description,
          issueDate: input.issueDate,
          dueDate: input.dueDate ??
            (customer.creditLimit == null ? null : addDays(input.issueDate, customer.creditTermDays)),
          total: fromCents(total),
          createdBy: userId,
          sourceType: 'receivable_invoice'
        }, { transaction });
  }
  createReceivableAccountingOpenItemFindByPk2(item, transaction) {
    return AccountingOpenItem.findByPk(item.id, {
          transaction,
          include: [
            { model: Customer, as: 'customer', attributes: ['name'] },
            { model: AccountingOpenItemPayment, as: 'payments' }
          ]
        });
  }
  settleOpenItemAccountingOpenItemFindByPk3(id, transaction) {
    return AccountingOpenItem.findByPk(id, {
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingOpenItem }
        });
  }
  settleOpenItemVendorFindByPk(item, transaction) {
    return Vendor.findByPk(item.vendorId, { transaction });
  }
  settleOpenItemAccountingOpenItemPaymentCreate(paymentId, item, input, amountText, journalId, userId, transaction) {
    return AccountingOpenItemPayment.create({
          id: paymentId,
          openItemId: item.id,
          paidAt: input.paidAt,
          amount: amountText,
          paymentMethod: input.paymentMethod,
          journalId,
          createdBy: userId
        }, { transaction });
  }
  /** Active customers or vendors (kind is 'customer' or 'vendor') for pickers. */
  listPartiesModelFindAll(kind) {
    const Model = kind === 'customer' ? Customer : Vendor;
    return Model.findAll({
        where: { active: true },
        attributes: ['id', 'name'],
        order: [['name', 'ASC']]
      });
  }
  listAssetsEquipmentFindAll() {
    return Equipment.findAll({
        where: { active: true },
        include: [{
          model: AccountingAssetSchedule,
          as: 'accountingSchedule',
          include: [{ model: AccountingAssetDepreciation, as: 'depreciations' }]
        }],
        order: [['name', 'ASC']]
      });
  }
  listAssetsAccountingJournalFindAll(equipmentIds) {
    return AccountingJournal.findAll({
            where: {
              sourceType: 'fixed_asset_acquisition',
              sourceId: { [Op.in]: equipmentIds }
            },
            attributes: ['sourceId']
          });
  }
  capitalizeAssetEquipmentFindByPk(equipmentId, transaction) {
    return Equipment.findByPk(equipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  capitalizeAssetAccountingJournalFindOne3(equipment, transaction) {
    return AccountingJournal.findOne({
          where: { sourceType: 'fixed_asset_acquisition', sourceId: equipment.id },
          transaction
        });
  }
  configureAssetEquipmentFindByPk2(equipmentId, transaction) {
    return Equipment.findByPk(equipmentId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  configureAssetAccountingJournalFindOne4(equipmentId, transaction) {
    return AccountingJournal.findOne({
          where: { sourceType: 'fixed_asset_acquisition', sourceId: equipmentId },
          transaction
        });
  }
  configureAssetAccountingAssetScheduleFindOne(equipmentId, transaction) {
    return AccountingAssetSchedule.findOne({
          where: { equipmentId },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  configureAssetAccountingAssetDepreciationCount(schedule, transaction) {
    return AccountingAssetDepreciation.count({
            where: { scheduleId: schedule.id },
            transaction
          });
  }
  configureAssetAccountingAssetScheduleCreate(equipmentId, input, transaction) {
    return AccountingAssetSchedule.create({ equipmentId, ...input }, { transaction });
  }
  postAssetDepreciationAccountingAssetScheduleFindOne2(equipmentId, transaction) {
    return AccountingAssetSchedule.findOne({
          where: { equipmentId, active: true },
          include: [{ model: Equipment, as: 'equipment' }],
          transaction,
          lock: { level: transaction.LOCK.UPDATE, of: AccountingAssetSchedule }
        });
  }
  postAssetDepreciationAccountingAssetDepreciationFindOne(schedule, periodDate, transaction) {
    return AccountingAssetDepreciation.findOne({
          where: { scheduleId: schedule.id, periodDate },
          transaction
        });
  }
  postAssetDepreciationAccountingAssetDepreciationFindOne2(schedule, transaction) {
    return AccountingAssetDepreciation.findOne({
          where: { scheduleId: schedule.id },
          order: [['periodDate', 'DESC']],
          transaction
        });
  }
  postAssetDepreciationAccountingAssetDepreciationFindAll(schedule, transaction) {
    return AccountingAssetDepreciation.findAll({
          where: { scheduleId: schedule.id },
          attributes: ['amount'],
          transaction
        });
  }
  postAssetDepreciationAccountingAssetDepreciationCreate(depreciationId, schedule, periodDate, fromCents, amount, journalId, userId, transaction) {
    return AccountingAssetDepreciation.create({
          id: depreciationId,
          scheduleId: schedule.id,
          periodDate,
          amount: fromCents(amount),
          journalId,
          createdBy: userId
        }, { transaction });
  }
  postScheduledDepreciationsAccountingAssetScheduleFindAll() {
    return AccountingAssetSchedule.findAll({
        where: { active: true },
        include: [{ model: Equipment, as: 'equipment', attributes: ['id', 'active', 'status'] }],
        order: [['startDate', 'ASC'], ['equipmentId', 'ASC']]
      });
  }
  postScheduledDepreciationsAccountingAssetDepreciationFindAll(schedule) {
    return AccountingAssetDepreciation.findAll({
          where: { scheduleId: schedule.id },
          attributes: ['periodDate']
        });
  }
  postInventoryLossJournalAccountingJournalFindOne(loss, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType: 'inventory_loss', sourceId: loss.id },
        transaction
      });
  }
  postInventoryAdjustmentJournalAccountingJournalFindOne(sourceType, eventId, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType, sourceId: eventId },
        transaction
      });
  }
  postSaleJournalAccountingJournalFindOne(sale, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType: 'pos_sale', sourceId: sale.id },
        transaction
      });
  }
  postSaleJournalCustomerFindByPk(sale, transaction) {
    return Customer.findByPk(sale.customerId, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  postSaleJournalAccountingAccountFindAll(paymentAccount, mixedTenderAccounts, onAccount, mappings, giftCardAmount, storeCreditAmount, toCents, sale, transaction) {
    return AccountingAccount.findAll({
        where: {
          code: { [Op.in]: [...new Set([
            ...(paymentAccount ? [paymentAccount] : []),
            ...mixedTenderAccounts.keys(),
            ...(onAccount ? [mappings.receivables] : []),
            ...(giftCardAmount > 0 ? [mappings.giftCardsLiability] : []),
            ...(storeCreditAmount > 0 ? [mappings.customerStoreCreditLiability] : []),
            ...(toCents(sale.tipAmount ?? 0) > 0 ? [mappings.staffTipsLiability] : []),
            mappings.salesRevenue, mappings.taxPayable, mappings.cogs, mappings.inventory
          ])] },
          active: true
        },
        transaction
      });
  }
  postSaleJournalAccountingOpenItemCreate(customer, sale, entryDate, addDays, fromCents, total, transaction) {
    return AccountingOpenItem.create({
          kind: 'receivable',
          customerId: customer.id,
          reference: sale.id,
          description: `Penjualan tempo POS ${sale.id}`,
          issueDate: entryDate,
          dueDate: addDays(entryDate, customer.creditTermDays),
          total: fromCents(total),
          createdBy: sale.userId,
          sourceType: 'pos_sale',
          sourceId: sale.id
        }, { transaction });
  }
  postGiftCardIssueJournalAccountingJournalFindOne(giftCardId, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType: 'gift_card_issue', sourceId: giftCardId },
        transaction
      });
  }
  postSaleReturnJournalAccountingJournalFindOne(saleReturn, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType: 'pos_sale_return', sourceId: saleReturn.id },
        transaction
      });
  }
  postSaleReturnJournalAccountingAccountFindAll(accountCodes, transaction) {
    return AccountingAccount.findAll({
        where: { code: { [Op.in]: accountCodes }, active: true },
        transaction
      });
  }
  postPurchaseJournalAccountingJournalFindOne(purchase, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType: 'pos_purchase', sourceId: purchase.id },
        transaction
      });
  }
  postPurchaseJournalAccountingAccountFindAll(mappings, transaction) {
    return AccountingAccount.findAll({
        where: { code: { [Op.in]: [mappings.inventory, mappings.payables] }, active: true },
        transaction
      });
  }
  postPurchaseJournalAccountingOpenItemCreate(purchase, entryDate, fromCents, amount, transaction) {
    return AccountingOpenItem.create({
        kind: 'payable',
        vendorId: purchase.vendorId,
        reference: purchase.invoiceNumber || purchase.id,
        description: `Pembelian ${purchase.invoiceNumber || purchase.id}`,
        issueDate: entryDate,
        dueDate: purchase.dueDate ?? entryDate,
        total: fromCents(amount),
        sourceType: 'pos_purchase',
        sourceId: purchase.id
      }, { transaction });
  }
  postPurchaseReceiptJournalAccountingJournalFindOne(sourceType, receipt, transaction) {
    return AccountingJournal.findOne({
        where: { sourceType, sourceId: receipt.id },
        transaction
      });
  }
  postPurchaseReceiptJournalAccountingOpenItemCreate(receipt, reference, description, fromCents, amount, sourceType, transaction) {
    return AccountingOpenItem.create({
        kind: 'payable',
        vendorId: receipt.vendorId,
        reference,
        description,
        issueDate: receipt.receivedDate,
        dueDate: receipt.dueDate ?? receipt.receivedDate,
        total: fromCents(amount),
        sourceType,
        sourceId: receipt.id,
        createdBy: receipt.createdBy
      }, { transaction });
  }
  closePeriodAccountingPeriodFindOne(endDate, startDate, transaction) {
    return AccountingPeriod.findOne({
          where: {
            startDate: { [Op.lte]: endDate },
            endDate: { [Op.gte]: startDate }
          },
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  closePeriodAccountingPeriodEventCreate(existing, userId, transaction) {
    return AccountingPeriodEvent.create({
              id: randomUUID(),
              accountingPeriodId: existing.id,
              eventType: 'closed',
              actorId: userId
            }, { transaction });
  }
  closePeriodAccountingPeriodCreate(startDate, endDate, userId, transaction) {
    return AccountingPeriod.create({
          startDate,
          endDate,
          status: 'closed',
          closedBy: userId
        }, { transaction });
  }
  closePeriodAccountingPeriodEventCreate2(period, userId, transaction) {
    return AccountingPeriodEvent.create({
          id: randomUUID(),
          accountingPeriodId: period.id,
          eventType: 'closed',
          actorId: userId
        }, { transaction });
  }
  reopenPeriodAccountingPeriodFindByPk(id, transaction) {
    return AccountingPeriod.findByPk(id, {
          transaction,
          lock: transaction.LOCK.UPDATE
        });
  }
  reopenPeriodAccountingPeriodEventCreate3(period, normalizedReason, userId, reopenedAt, transaction) {
    return AccountingPeriodEvent.create({
          id: randomUUID(),
          accountingPeriodId: period.id,
          eventType: 'reopened',
          reason: normalizedReason,
          actorId: userId,
          occurredAt: reopenedAt
        }, { transaction });
  }
  listPeriodsAccountingPeriodFindAll() {
    return AccountingPeriod.findAll({
        include: [{ model: AccountingPeriodEvent, as: 'events', separate: true, order: [['occurredAt', 'DESC']] }],
        order: [['startDate', 'DESC']]
      });
  }
  reportProductFindAll() {
    return Product.findAll({ where: { active: true }, order: [['name', 'ASC']] });
  }
  reportRawMaterialFindAll() {
    return RawMaterial.findAll({ where: { active: true }, order: [['name', 'ASC']] });
  }
  forecastCashFlowAccountingAccountFindAll(cashFlowModels, mappings) {
    return cashFlowModels.AccountingAccount.findAll({
        where: { code: { [Op.in]: [...new Set(Object.values(mappings.paymentMethods))] }, active: true },
        attributes: ['id']
      });
  }
  forecastCashFlowAccountingOpenItemFindAll(cashFlowModels) {
    return cashFlowModels.AccountingOpenItem.findAll({
          where: { status: { [Op.in]: ['open', 'partial'] } },
          attributes: ['id', 'kind', 'reference', 'dueDate', 'total', 'settledAmount']
        });
  }
  /** Accounts mapped to payment methods, used for the cash-flow report. */
  cashFlowAccounts(codes) {
    return AccountingAccount.findAll({ where: { code: { [Op.in]: codes } } });
  }
}
