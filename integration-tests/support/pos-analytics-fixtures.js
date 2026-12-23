// Fixture data for the POS analytics reports: one warehouse with a closed cashier shift, cash and mixed-tender sales,
// a pending sale with an approved void, a return and an exchange. Created inside the caller's transaction.
import { randomUUID } from 'node:crypto';
import {
  AccountingAccount, AccountingJournal, AccountingJournalLine, CashierShift, InventoryWarehouse, PosPromotion, Product, Sale, SaleExchange, SaleItem,
  SaleReturn, SaleReturnLine, SaleVoidRequest, StoreBranch
} from '../../src/config/models.js';

export async function createPosAnalyticsFixtures(userId, transaction) {
  const options = { transaction };
  const key = randomUUID().slice(0, 6).toUpperCase();
  const now = Date.now();
  const branch = await StoreBranch.create({ code: `IT-${key}`, name: `IT Cabang ${key}` }, options);
  const warehouse = await InventoryWarehouse.create({ code: `IT-${key}`, name: `IT Gudang ${key}`, branchId: branch.id }, options);
  const product = (name, category) => Product.create({ name: `IT ${name} ${key}`, sku: `IT-${name}-${key}`, category, salePrice: 100, costPrice: 50, unit: 'pcs' }, options);
  const [tool, material] = [await product('Palu', 'Alat'), await product('Paku', 'Bahan')];
  const promotion = await PosPromotion.create({
    name: `IT Promo ${key}`, promotionType: 'amount', value: 5, startsAt: new Date(now - 86400000), endsAt: new Date(now + 86400000)
  }, options);
  const shift = await CashierShift.create({
    userId, warehouseId: warehouse.id, status: 'closed', openingFloat: 0, openedAt: new Date(now - 7200000), closedAt: new Date(now - 3600000)
  }, options);
  const sale = (values) => Sale.create({
    userId, warehouseId: warehouse.id, discountType: 'amount', discountValue: 0, discountAmount: 0, taxRate: 0, taxAmount: 0, changeDue: 0,
    status: 'done', ...values, amountPaid: values.total
  }, options);
  const item = (saleId, productRow, quantity, lineTotal, costPrice, promotionId = null) => SaleItem.create({
    saleId, productId: productRow.id, productName: productRow.name, sku: productRow.sku, unitPrice: lineTotal / quantity, quantity, lineTotal, costPrice, promotionId
  }, options);

  const cashSale = await sale({ cashierShiftId: shift.id, paymentMethod: 'cash', subtotal: 300, discountAmount: 30, total: 270 });
  const toolLine = await item(cashSale.id, tool, 2, 200, 60);
  await item(cashSale.id, material, 1, 100, 40, promotion.id);
  const mixedSale = await sale({
    cashierShiftId: shift.id, paymentMethod: 'mixed', subtotal: 120.5, total: 120.5,
    paymentBreakdown: [{ method: 'cash', amount: 50 }, { method: 'card', amount: 70.5 }]
  });
  await item(mixedSale.id, tool, 1, 100, 60);
  await item(mixedSale.id, material, 3, 21, 5);
  const pendingSale = await sale({ status: 'waiting', paymentMethod: 'qris', subtotal: 80, total: 80 });
  const voidedSale = await sale({ status: 'voided', paymentMethod: 'cash', subtotal: 60, total: 60 });
  const voidReturn = await SaleReturn.create({
    saleId: voidedSale.id, reason: 'Void', refundPaymentMethod: 'cash', refundAmount: 60, revenueAmount: 60, taxAmount: 0, restockedCost: 0
  }, options);
  await SaleVoidRequest.create({
    id: randomUUID(), saleId: voidedSale.id, reason: 'IT batal', status: 'approved', requestedBy: userId, decisionBy: userId,
    decisionAt: new Date(now), saleReturnId: voidReturn.id
  }, options);

  const [cash, revenue] = await Promise.all(['1', '2'].map((suffix) => AccountingAccount.create({
    code: `8${key}${suffix}`, name: `IT Akun ${suffix}`, type: suffix === '1' ? 'asset' : 'revenue', normalBalance: suffix === '1' ? 'debit' : 'credit'
  }, options)));
  const journal = await AccountingJournal.create({ branchId: branch.id, entryDate: new Date(now).toISOString().slice(0, 10), description: 'IT POS', sourceType: 'pos_sale', sourceId: cashSale.id }, options);
  await AccountingJournalLine.bulkCreate([
    { journalId: journal.id, accountId: cash.id, debit: 270, credit: 0 },
    { journalId: journal.id, accountId: revenue.id, debit: 0, credit: 270 }
  ], options);

  const saleReturn = await SaleReturn.create({
    saleId: cashSale.id, reason: 'Rusak', refundPaymentMethod: 'cash', refundAmount: 100, revenueAmount: 90, taxAmount: 0, restockedCost: 30
  }, options);
  await SaleReturnLine.create({ returnId: saleReturn.id, saleItemId: toolLine.id, quantity: 1, restocked: true, revenueAmount: 90, taxAmount: 0, costAmount: 30 }, options);
  const replacement = await sale({ paymentMethod: 'cash', subtotal: 95, total: 95 });
  await item(replacement.id, material, 1, 95, 40);
  await SaleExchange.create({
    id: randomUUID(), sourceSaleId: cashSale.id, saleReturnId: saleReturn.id, replacementSaleId: replacement.id,
    idempotencyKey: `IT-${key}`, requestHash: key, refundAmount: 0, storeCreditUsed: 0, createdBy: userId
  }, options);

  return {
    branch, warehouse, tool, material, promotion, shift, cashSale, mixedSale, pendingSale, voidedSale, replacement, saleReturn,
    window: { start: new Date(now - 86400000).toISOString(), end: new Date(now + 86400000).toISOString(), warehouseId: warehouse.id, cashierId: null }
  };
}
