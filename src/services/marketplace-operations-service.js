import { createHash, randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { channelAdapterService } from './channel-adapter-service.js';
import { MarketplaceOperationsRepository } from '../repositories/marketplace-operations-repository.js';
import { TransactionManager } from '../repositories/transaction-manager.js';

const channels = new Set(['tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','google_merchant','whatsapp']);
const orderChannels = new Set(['tokopedia','shopee','tiktok_shop','lazada','instagram','facebook','whatsapp']);
const sha = (value) => createHash('sha256').update(value).digest('hex');

function parseCsvRow(line) {
  const cells = []; let value = ''; let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"') { value += '"'; i += 1; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { cells.push(value.trim()); value = ''; }
    else value += c;
  }
  if (quoted) throw new AppError(400, 'INVALID_MARKETPLACE_CSV', 'CSV memiliki tanda kutip yang tidak berpasangan');
  cells.push(value.trim()); return cells;
}

function parseOrderCsv(csv, channel) {
  if (!orderChannels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini tidak menerima order');
  if (typeof csv !== 'string' || Buffer.byteLength(csv, 'utf8') > 5 * 1024 * 1024) throw new AppError(413, 'CSV_TOO_LARGE', 'CSV maksimum 5 MB');
  const rows = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (rows.length < 2 || rows.length > 10001) throw new AppError(400, 'INVALID_MARKETPLACE_CSV', 'CSV harus memiliki header dan 1-10.000 baris');
  const headers = parseCsvRow(rows.shift()).map((x) => x.toLowerCase());
  const required = ['order_id','sku','quantity'];
  const missing = required.filter((name) => !headers.includes(name));
  if (missing.length) throw new AppError(400, 'INVALID_MARKETPLACE_CSV', `Kolom wajib tidak ada: ${missing.join(', ')}`);
  const index = Object.fromEntries(headers.map((name, i) => [name, i]));
  const orders = new Map();
  rows.forEach((line, rowIndex) => {
    const cells = parseCsvRow(line);
    const get = (name) => index[name] === undefined ? '' : (cells[index[name]] ?? '');
    const orderId = get('order_id'); const sku = get('sku');
    const quantity = Number(get('quantity')); const unitPrice = Number(get('unit_price') || 0);
    if (!orderId || !sku || !Number.isFinite(quantity) || quantity <= 0 || quantity > 100000 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new AppError(400, 'INVALID_MARKETPLACE_CSV_ROW', `Baris ${rowIndex + 2} memiliki order_id, SKU, quantity, atau unit_price yang tidak valid`);
    }
    const order = orders.get(orderId) ?? { externalOrderId: orderId, status: get('status') || 'pending', createdAt: get('created_at') || null, phone: get('buyer_phone') || null, statedTotal: get('total') || null, lines: [] };
    order.lines.push({ externalSku: sku, quantity, unitPrice: unitPrice.toFixed(2) });
    orders.set(orderId, order);
  });
  return [...orders.values()];
}

export function createMarketplaceOperationsService({ db, adapter = channelAdapterService } = {}) {
  const transactionManager = new TransactionManager(db);
  const sqlRepository = new MarketplaceOperationsRepository(db);
  async function prepareOrders({ channel, storeKey = 'default', csv }) {
    const orders = parseOrderCsv(csv, channel);
    const skus = [...new Set(orders.flatMap((order) => order.lines.map((line) => line.externalSku)))];
    const mappings = await sqlRepository.prepareOrdersMarketplaceSkuMappings({ channel, storeKey, skus: skus.length ? skus : ['__none__'] });
    const bySku = new Map(mappings.map((row) => [row.externalSku, row]));
    const ids = orders.map((order) => order.externalOrderId);
    const existing = await sqlRepository.prepareOrdersMarketplaceImportedOrders({ channel, storeKey, ids: ids.length ? ids : ['__none__'] });
    const existingIds = new Set(existing.map((row) => row.externalOrderId));
    return orders.map((order) => {
      const missingSkus = [...new Set(order.lines.filter((line) => !bySku.has(line.externalSku)).map((line) => line.externalSku))];
      const resolvedLines = order.lines.map((line) => ({ ...line, ...(bySku.has(line.externalSku) ? { productId: bySku.get(line.externalSku).productId, productName: bySku.get(line.externalSku).name } : {}) }));
      const total = order.statedTotal === null ? resolvedLines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0) : Number(order.statedTotal);
      if (!Number.isFinite(total) || total < 0) throw new AppError(400, 'INVALID_MARKETPLACE_TOTAL', `Total pesanan ${order.externalOrderId} tidak valid`);
      return { ...order, lines: resolvedLines, missingSkus, duplicate: existingIds.has(order.externalOrderId), total: total.toFixed(2), ready: missingSkus.length === 0 && !existingIds.has(order.externalOrderId) };
    });
  }

  function quoteCsv(value) { const text = String(value ?? ''); return `"${text.replaceAll('"', '""')}"`; }
  function providerOrdersCsv(orders) {
    const header = ['order_id','sku','quantity','unit_price','status','created_at','buyer_phone','total'];
    const lines = [header.join(',')];
    for (const order of orders) {
      const items = order.lines ?? order.items ?? [];
      if (!Array.isArray(items) || !items.length) continue;
      for (const item of items) lines.push([
        order.orderId ?? order.id ?? order.order_id, item.sku ?? item.externalSku ?? item.sellerSku ?? item.seller_sku,
        item.quantity ?? item.qty, item.unitPrice ?? item.unit_price ?? item.price ?? 0, order.status ?? order.orderStatus ?? 'pending',
        order.createdAt ?? order.created_at ?? '', order.buyerPhone ?? order.buyer_phone ?? '', order.total ?? order.orderTotal ?? ''
      ].map(quoteCsv).join(','));
    }
    return lines.join('\n');
  }

  return {
    async publishListing({ channel, storeKey = 'default', productId, externalSku, price, safetyStock = 0, listingPayload }) {
      if (!['tokopedia','shopee','tiktok_shop','lazada'].includes(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini belum mendukung pembuatan listing langsung');
      if (!externalSku?.trim() || !listingPayload || typeof listingPayload !== 'object' || Array.isArray(listingPayload)) throw new AppError(400, 'LISTING_DETAILS_REQUIRED', 'SKU eksternal dan atribut listing provider wajib disertakan');
      const [products] = await sqlRepository.publishListing({ productId });
      const product = products[0];
      if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produk aktif tidak ditemukan');
      const available = Math.max(0, Number(product.stock) - Number(product.reserved) - Number(safetyStock));
      const result = await adapter.marketplace.publishProduct({ channel, storeKey, productId, product, sku: externalSku.trim(), price: Number(price ?? product.salePrice), quantity: available, listingPayload });
      const data = result.response ?? result.data ?? result;
      const externalItemId = data.item_id ?? data.product_id ?? data.itemId ?? data.productId;
      const externalVariantId = data.model_id ?? data.sku_id ?? data.sku_list?.[0]?.sku_id ?? data.skus?.[0]?.id;
      const mapping = await this.saveMapping({ channel, storeKey, productId, externalSku: externalSku.trim(),
        externalVariantId: externalItemId && externalVariantId ? `${externalItemId}:${externalVariantId}` : (externalItemId ? String(externalItemId) : null),
        safetyStock: Number(safetyStock), priceMode: 'fixed', priceValue: Number(price ?? product.salePrice), commissionPercent: 0, active: true });
      return { result, mapping, availableToPublish: available };
    },
    async importPayoutCsv({ channel, storeKey = 'default', sourceName = 'marketplace-payout.csv', csv, actorId }) {
      if (!['tokopedia','shopee','tiktok_shop','lazada'].includes(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Rekonsiliasi payout hanya tersedia untuk marketplace');
      if (typeof csv !== 'string' || Buffer.byteLength(csv, 'utf8') > 5 * 1024 * 1024) throw new AppError(413, 'CSV_TOO_LARGE', 'CSV maksimum 5 MB');
      const rows = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
      if (rows.length < 2 || rows.length > 5001) throw new AppError(400, 'INVALID_PAYOUT_CSV', 'CSV harus memiliki header dan 1-5.000 baris');
      const headers = parseCsvRow(rows.shift()).map((item) => item.toLowerCase());
      const required = ['payout_id','order_id','gross','commission','shipping_fee','other_fee','net'];
      const missing = required.filter((item) => !headers.includes(item));
      if (missing.length) throw new AppError(400, 'INVALID_PAYOUT_CSV', `Kolom wajib tidak ada: ${missing.join(', ')}`);
      const index = Object.fromEntries(headers.map((name, position) => [name, position]));
      const parsed = rows.map((line, lineIndex) => {
        const cells = parseCsvRow(line); const get = (name) => cells[index[name]] ?? '';
        const money = (name) => Number(get(name));
        const row = { payoutId: get('payout_id'), orderId: get('order_id'), gross: money('gross'), commission: money('commission'), shipping: money('shipping_fee'), other: money('other_fee'), net: money('net'), currency: (get('currency') || 'IDR').toUpperCase(), settledAt: get('settled_at') || null, raw: Object.fromEntries(headers.map((name, position) => [name, cells[position] ?? ''])) };
        if (!row.payoutId || !row.orderId || [row.gross,row.commission,row.shipping,row.other,row.net].some((value) => !Number.isFinite(value)) || row.gross < 0 || row.net < 0 || !/^[A-Z]{3}$/.test(row.currency) || (row.settledAt && Number.isNaN(Date.parse(row.settledAt)))) {
          throw new AppError(400, 'INVALID_PAYOUT_CSV_ROW', `Baris ${lineIndex + 2} berisi ID, nominal, mata uang, atau tanggal settlement yang tidak valid`);
        }
        return row;
      });
      const importId = randomUUID();
      return transactionManager.run(async (transaction) => {
        const imported = { matched: 0, variance: 0, unmatched: 0 };
        await sqlRepository.currency({ id: importId, channel, storeKey, sourceName: String(sourceName).slice(0,180), count: parsed.length, actorId: actorId ?? null }, transaction);
        for (const row of parsed) {
          const [matches] = await sqlRepository.statementMarketplaceImportedOrders({ channel, storeKey, orderId: row.orderId }, transaction);
          const order = matches[0];
          const expectedNet = Number((row.gross - row.commission - row.shipping - row.other).toFixed(2));
          const arithmeticMismatch = Math.abs(expectedNet - row.net) > 0.01;
          const orderMismatch = order && Math.abs(Number(order.orderTotal) - row.gross) > 0.01;
          const matchStatus = !order ? 'unmatched' : (arithmeticMismatch || orderMismatch ? 'variance' : 'matched');
          const [inserted] = await sqlRepository.statementInsertMarketplacePayoutRows({
            id: randomUUID(), importId, channel, storeKey, payoutId: row.payoutId, orderId: row.orderId, saleId: order?.localSaleId ?? null,
            gross: row.gross, commission: row.commission, shipping: row.shipping, other: row.other, net: row.net, currency: row.currency,
            settledAt: row.settledAt, status: matchStatus, expected: order ? Number(order.orderTotal) : null,
            variance: Number((row.net - expectedNet).toFixed(2)), raw: JSON.stringify(row.raw)
          }, transaction);
          if (inserted.length) imported[matchStatus] += 1;
        }
        await sqlRepository.statementUpdateMarketplacePayoutImports({ id: importId, ...imported }, transaction);
        return { importId, rowCount: parsed.length, ...imported };
      });
    },
    async listPayoutRows({ channel, status, limit = 100 }) {
      return sqlRepository.listPayoutRows({ channel: channel ?? null, status: status ?? null, limit: Math.min(Math.max(Number(limit) || 100,1),500) });
    },
    async listMappings({ channel, storeKey = 'default' }) {
      if (!channels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal tidak didukung');
      return sqlRepository.listMappings({ channel, storeKey });
    },
    async saveMapping(input) {
      if (!channels.has(input.channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal tidak didukung');
      const id = randomUUID();
      const [rows] = await sqlRepository.saveMapping({ id, ...input });
      return rows[0];
    },
    async calculateChannelStock({ channel, storeKey = 'default', productId }) {
      const [row] = await sqlRepository.calculateChannelStock({ channel, storeKey, productId });
      if (!row) throw new AppError(404, 'CHANNEL_SKU_NOT_FOUND', 'Pemetaan SKU kanal tidak ditemukan');
      return { externalSku: row.externalSku, externalVariantId: row.externalVariantId, onHand: Number(row.stock), reserved: Number(row.reserved), safetyStock: Number(row.safetyStock), availableToPublish: Math.max(0, Number(row.stock) - Number(row.reserved) - Number(row.safetyStock)) };
    },
    async syncStock({ channel, storeKey = 'default', productId }) {
      const stock = await this.calculateChannelStock({ channel, storeKey, productId });
      const result = await adapter.marketplace.syncInventory({ channel, storeKey, productId, sku: stock.externalSku, externalVariantId: stock.externalVariantId, quantity: stock.availableToPublish });
      await sqlRepository.syncStock({ channel, storeKey, productId });
      return { ...stock, result };
    },
    async calculateChannelPrice({ channel, storeKey = 'default', productId }) {
      const [row] = await sqlRepository.calculateChannelPrice({ channel, storeKey, productId });
      if (!row) throw new AppError(404, 'CHANNEL_SKU_NOT_FOUND', 'Pemetaan SKU kanal tidak ditemukan');
      const base = Number(row.basePrice); const value = Number(row.priceValue); const commission = Number(row.commissionPercent) / 100;
      if (commission >= 1) throw new AppError(409, 'CHANNEL_COMMISSION_INVALID', 'Komisi kanal harus kurang dari 100% agar harga jual dapat dihitung');
      const preFee = row.priceMode === 'fixed' ? value : row.priceMode === 'markup' ? base + value : base;
      const price = preFee / (1 - commission);
      return { externalSku: row.externalSku, externalVariantId: row.externalVariantId, basePrice: base, commissionPercent: Number(row.commissionPercent), channelPrice: Number(price.toFixed(2)) };
    },
    async syncPrice({ channel, storeKey = 'default', productId }) {
      const price = await this.calculateChannelPrice({ channel, storeKey, productId });
      const result = await adapter.marketplace.publishProduct({ channel, storeKey, productId, sku: price.externalSku, externalVariantId: price.externalVariantId, price: price.channelPrice });
      await sqlRepository.syncPrice({ channel, storeKey, productId });
      return { ...price, result };
    },
    async previewCsv(input) { return prepareOrders(input); },
    async importCsv(input) {
      const orders = await prepareOrders(input);
      const skipped = orders.filter((order) => !order.ready);
      const ready = orders.filter((order) => order.ready);
      let imported = 0; let suspectedDuplicates = 0;
      for (const order of ready) {
        const normalizedPhone = String(order.phone ?? '').replace(/\D/g, '');
        const phoneHash = normalizedPhone.length >= 8 ? sha(normalizedPhone) : null;
        const createdAt = order.createdAt && !Number.isNaN(Date.parse(order.createdAt)) ? new Date(order.createdAt) : null;
        let suspectId = null;
        if (phoneHash && createdAt) {
          const [suspect] = await sqlRepository.statementMarketplaceImportedOrders2({ phoneHash, total: order.total, fromDate: new Date(createdAt.getTime()-5*60*1000), toDate: new Date(createdAt.getTime()+5*60*1000) });
          suspectId = suspect?.id ?? null;
        }
        const [created] = await sqlRepository.statementInsertMarketplaceImportedOrders({ id: randomUUID(), channel: input.channel, storeKey: input.storeKey ?? 'default', externalOrderId: order.externalOrderId, status: order.status,
            createdAt, phoneHash, total: order.total, lines: JSON.stringify(order.lines), raw: JSON.stringify({ ...order, phone: undefined }), suspectId,
            importSource: input.source === 'api' ? 'api' : 'csv' });
        if (created) { imported += 1; if (suspectId) suspectedDuplicates += 1; }
      }
      return { imported, skipped: skipped.length, suspectedDuplicates, skippedOrders: skipped.map((order) => ({ externalOrderId: order.externalOrderId, missingSkus: order.missingSkus, duplicate: order.duplicate })) };
    },
    async setSyncJob({ channel, storeKey = 'default', enabled = true }) {
      if (!orderChannels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini tidak menerima order');
      if (enabled) {
        if (!config.marketplace.enabled || (config.marketplace.provider === 'custom' && !config.marketplace.adapterModule)) throw new AppError(503, 'MARKETPLACE_NOT_CONFIGURED', 'Aktifkan dan konfigurasi adapter marketplace sebelum menjadwalkan impor');
        const id = randomUUID();
        const [rows] = await sqlRepository.statementInsertMarketplaceSyncJobs({ id, channel, storeKey });
        return rows[0];
      }
      await sqlRepository.statementDeleteMarketplaceSyncJobs({ channel, storeKey });
      return { channel, storeKey, status: 'disabled' };
    },
    async listSyncJobs() {
      return sqlRepository.listSyncJobs();
    },
    async pullOrders({ channel, storeKey = 'default', cursor = null }) {
      if (!orderChannels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini tidak menerima order');
      const result = await adapter.marketplace.pullOrders({ channel, storeKey, cursor });
      const orders = Array.isArray(result) ? result : result?.orders;
      if (!Array.isArray(orders)) throw new AppError(502, 'INVALID_MARKETPLACE_RESPONSE', 'Adapter harus mengembalikan daftar orders');
      const csv = providerOrdersCsv(orders);
      const imported = csv.split('\n').length > 1 ? await this.importCsv({ channel, storeKey, csv, source: 'api' }) : { imported: 0, skipped: 0, suspectedDuplicates: 0 };
      // Order statuses and the sync cursor move together: a failure leaves the cursor where it was, so the pull is retried.
      await transactionManager.run(async (transaction) => {
        for (const order of orders) {
          if (!order.orderId || !order.status) continue;
          await sqlRepository.statementUpdateMarketplaceImportedOrders({ channel, storeKey, orderId: String(order.orderId), status: String(order.status).slice(0,40).toLowerCase() }, transaction);
        }
        await sqlRepository.statementUpdateMarketplaceSyncJobs({ cursor: result?.nextCursor ?? null, channel, storeKey }, transaction);
      });
      return { ...imported, nextCursor: result?.nextCursor ?? null };
    },
    async runDueSyncJobs() {
      await sqlRepository.runDueSyncJobsUpdateMarketplaceSyncJobs();
      const due = await sqlRepository.runDueSyncJobsUpdateMarketplaceSyncJobs2();
      for (const job of due) {
        try { await this.pullOrders(job); }
        catch (error) {
          await sqlRepository.statementUpdateMarketplaceSyncJobs2({ error: String(error?.message ?? 'Marketplace import failed').slice(0,1000), channel: job.channel, storeKey: job.storeKey });
        }
      }
      return due.length;
    },
    async listOrders({ channel, storeKey = 'default', limit = 100 }) {
      return sqlRepository.listOrders({ channel: channel ?? null, storeKey: storeKey ?? null, limit: Math.min(Math.max(Number(limit) || 100,1),500) });
    }
  };
}

export const marketplaceOperationsService = createMarketplaceOperationsService();
