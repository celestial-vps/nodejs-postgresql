import { createHash, randomUUID } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { channelAdapterService } from './channel-adapter-service.js';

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

export function createMarketplaceOperationsService({ db = sequelize, adapter = channelAdapterService } = {}) {
  async function prepareOrders({ channel, storeKey = 'default', csv }) {
    const orders = parseOrderCsv(csv, channel);
    const skus = [...new Set(orders.flatMap((order) => order.lines.map((line) => line.externalSku)))];
    const mappings = await db.query(`SELECT m.external_sku AS "externalSku",m.product_id AS "productId",p.name,p.sku
      FROM marketplace_sku_mappings m JOIN products p ON p.id=m.product_id
      WHERE m.channel=:channel AND m.store_key=:storeKey AND m.active=true AND m.external_sku IN (:skus)`, {
      replacements: { channel, storeKey, skus: skus.length ? skus : ['__none__'] }, type: QueryTypes.SELECT
    });
    const bySku = new Map(mappings.map((row) => [row.externalSku, row]));
    const ids = orders.map((order) => order.externalOrderId);
    const existing = await db.query(`SELECT external_order_id AS "externalOrderId" FROM marketplace_imported_orders
      WHERE channel=:channel AND store_key=:storeKey AND external_order_id IN (:ids)`, {
      replacements: { channel, storeKey, ids: ids.length ? ids : ['__none__'] }, type: QueryTypes.SELECT
    });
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
      const [products] = await db.query(`SELECT p.id,p.name,p.description,p.sku,p.stock,p.sale_price AS "salePrice",
        COALESCE((SELECT sum(r.quantity) FROM inventory_reservations r WHERE r.product_id=p.id AND r.status IN ('reserved','checkout') AND (r.expires_at IS NULL OR r.expires_at>now())),0) AS reserved
        FROM products p WHERE p.id=:productId AND p.active=true`, { replacements: { productId } });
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
      return db.transaction(async (transaction) => {
        const imported = { matched: 0, variance: 0, unmatched: 0 };
        await db.query(`INSERT INTO marketplace_payout_imports (id,channel,store_key,source_name,row_count,imported_by)
          VALUES (:id,:channel,:storeKey,:sourceName,:count,:actorId)`, { replacements: { id: importId, channel, storeKey, sourceName: String(sourceName).slice(0,180), count: parsed.length, actorId: actorId ?? null }, transaction });
        for (const row of parsed) {
          const [matches] = await db.query(`SELECT id,local_sale_id AS "localSaleId",order_total AS "orderTotal" FROM marketplace_imported_orders
            WHERE channel=:channel AND store_key=:storeKey AND external_order_id=:orderId`, { replacements: { channel, storeKey, orderId: row.orderId }, transaction });
          const order = matches[0];
          const expectedNet = Number((row.gross - row.commission - row.shipping - row.other).toFixed(2));
          const arithmeticMismatch = Math.abs(expectedNet - row.net) > 0.01;
          const orderMismatch = order && Math.abs(Number(order.orderTotal) - row.gross) > 0.01;
          const matchStatus = !order ? 'unmatched' : (arithmeticMismatch || orderMismatch ? 'variance' : 'matched');
          const [inserted] = await db.query(`INSERT INTO marketplace_payout_rows (id,import_id,channel,store_key,provider_payout_id,external_order_id,local_sale_id,
            gross_amount,commission_amount,shipping_amount,other_fee_amount,net_amount,currency,settled_at,match_status,expected_amount,variance_amount,raw_data)
            VALUES (:id,:importId,:channel,:storeKey,:payoutId,:orderId,:saleId,:gross,:commission,:shipping,:other,:net,:currency,:settledAt,:status,:expected,:variance,CAST(:raw AS jsonb))
            ON CONFLICT(channel,store_key,provider_payout_id,external_order_id) DO NOTHING RETURNING id`, { replacements: {
            id: randomUUID(), importId, channel, storeKey, payoutId: row.payoutId, orderId: row.orderId, saleId: order?.localSaleId ?? null,
            gross: row.gross, commission: row.commission, shipping: row.shipping, other: row.other, net: row.net, currency: row.currency,
            settledAt: row.settledAt, status: matchStatus, expected: order ? Number(order.orderTotal) : null,
            variance: Number((row.net - expectedNet).toFixed(2)), raw: JSON.stringify(row.raw)
          }, transaction });
          if (inserted.length) imported[matchStatus] += 1;
        }
        await db.query(`UPDATE marketplace_payout_imports SET matched_count=:matched,variance_count=:variance,unmatched_count=:unmatched WHERE id=:id`, {
          replacements: { id: importId, ...imported }, transaction
        });
        return { importId, rowCount: parsed.length, ...imported };
      });
    },
    async listPayoutRows({ channel, status, limit = 100 }) {
      return db.query(`SELECT id,channel,store_key AS "storeKey",provider_payout_id AS "payoutId",external_order_id AS "externalOrderId",
        local_sale_id AS "localSaleId",gross_amount AS gross,commission_amount AS commission,shipping_amount AS "shippingFee",
        other_fee_amount AS "otherFee",net_amount AS net,currency,settled_at AS "settledAt",match_status AS "matchStatus",
        expected_amount AS expected,variance_amount AS variance,created_at AS "createdAt"
        FROM marketplace_payout_rows WHERE (:channel IS NULL OR channel=:channel) AND (:status IS NULL OR match_status=:status)
        ORDER BY created_at DESC LIMIT :limit`, { replacements: { channel: channel ?? null, status: status ?? null, limit: Math.min(Math.max(Number(limit) || 100,1),500) }, type: QueryTypes.SELECT });
    },
    async listMappings({ channel, storeKey = 'default' }) {
      if (!channels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal tidak didukung');
      return db.query(`SELECT m.id,m.channel,m.store_key AS "storeKey",m.product_id AS "productId",p.name AS "productName",p.sku,
        m.external_sku AS "externalSku",m.external_variant_id AS "externalVariantId",m.price_mode AS "priceMode",m.price_value AS "priceValue",
        m.commission_percent AS "commissionPercent",m.safety_stock AS "safetyStock",m.active,m.last_synced_at AS "lastSyncedAt"
        FROM marketplace_sku_mappings m JOIN products p ON p.id=m.product_id WHERE m.channel=:channel AND m.store_key=:storeKey ORDER BY p.name`,
      { replacements: { channel, storeKey }, type: QueryTypes.SELECT });
    },
    async saveMapping(input) {
      if (!channels.has(input.channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal tidak didukung');
      const id = randomUUID();
      const [rows] = await db.query(`INSERT INTO marketplace_sku_mappings (id,channel,store_key,product_id,external_sku,external_variant_id,price_mode,price_value,commission_percent,safety_stock,active)
        VALUES (:id,:channel,:storeKey,:productId,:externalSku,:externalVariantId,:priceMode,:priceValue,:commissionPercent,:safetyStock,:active)
        ON CONFLICT (channel,store_key,external_sku) DO UPDATE SET product_id=EXCLUDED.product_id,external_variant_id=EXCLUDED.external_variant_id,
          price_mode=EXCLUDED.price_mode,price_value=EXCLUDED.price_value,commission_percent=EXCLUDED.commission_percent,safety_stock=EXCLUDED.safety_stock,
          active=EXCLUDED.active,updated_at=now() RETURNING id`, { replacements: { id, ...input } });
      return rows[0];
    },
    async calculateChannelStock({ channel, storeKey = 'default', productId }) {
      const [row] = await db.query(`SELECT m.external_sku AS "externalSku",m.external_variant_id AS "externalVariantId",m.safety_stock AS "safetyStock",p.stock,
        COALESCE((SELECT sum(r.quantity) FROM inventory_reservations r WHERE r.product_id=p.id AND r.status IN ('reserved','checkout') AND (r.expires_at IS NULL OR r.expires_at>now())),0) AS reserved
        FROM marketplace_sku_mappings m JOIN products p ON p.id=m.product_id WHERE m.channel=:channel AND m.store_key=:storeKey AND m.product_id=:productId AND m.active=true`,
      { replacements: { channel, storeKey, productId }, type: QueryTypes.SELECT });
      if (!row) throw new AppError(404, 'CHANNEL_SKU_NOT_FOUND', 'Pemetaan SKU kanal tidak ditemukan');
      return { externalSku: row.externalSku, externalVariantId: row.externalVariantId, onHand: Number(row.stock), reserved: Number(row.reserved), safetyStock: Number(row.safetyStock), availableToPublish: Math.max(0, Number(row.stock) - Number(row.reserved) - Number(row.safetyStock)) };
    },
    async syncStock({ channel, storeKey = 'default', productId }) {
      const stock = await this.calculateChannelStock({ channel, storeKey, productId });
      const result = await adapter.marketplace.syncInventory({ channel, storeKey, productId, sku: stock.externalSku, externalVariantId: stock.externalVariantId, quantity: stock.availableToPublish });
      await db.query('UPDATE marketplace_sku_mappings SET last_synced_at=now() WHERE channel=:channel AND store_key=:storeKey AND product_id=:productId', { replacements: { channel, storeKey, productId } });
      return { ...stock, result };
    },
    async calculateChannelPrice({ channel, storeKey = 'default', productId }) {
      const [row] = await db.query(`SELECT m.external_sku AS "externalSku",m.external_variant_id AS "externalVariantId",m.price_mode AS "priceMode",
        m.price_value AS "priceValue",m.commission_percent AS "commissionPercent",p.sale_price AS "basePrice"
        FROM marketplace_sku_mappings m JOIN products p ON p.id=m.product_id WHERE m.channel=:channel AND m.store_key=:storeKey AND m.product_id=:productId AND m.active=true`,
      { replacements: { channel, storeKey, productId }, type: QueryTypes.SELECT });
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
      await db.query('UPDATE marketplace_sku_mappings SET last_synced_at=now() WHERE channel=:channel AND store_key=:storeKey AND product_id=:productId', { replacements: { channel, storeKey, productId } });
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
          const [suspect] = await db.query(`SELECT id FROM marketplace_imported_orders WHERE buyer_phone_hash=:phoneHash AND abs(order_total-:total)<0.01
            AND order_created_at BETWEEN :fromDate AND :toDate ORDER BY imported_at LIMIT 1`, {
            replacements: { phoneHash, total: order.total, fromDate: new Date(createdAt.getTime()-5*60*1000), toDate: new Date(createdAt.getTime()+5*60*1000) }, type: QueryTypes.SELECT
          });
          suspectId = suspect?.id ?? null;
        }
        const [, meta] = await db.query(`INSERT INTO marketplace_imported_orders (id,channel,store_key,external_order_id,external_status,order_created_at,buyer_phone_hash,order_total,lines,raw_payload,suspected_duplicate_of,import_source)
          VALUES (:id,:channel,:storeKey,:externalOrderId,:status,:createdAt,:phoneHash,:total,CAST(:lines AS jsonb),CAST(:raw AS jsonb),:suspectId,:importSource) ON CONFLICT (channel,store_key,external_order_id) DO NOTHING`, {
          replacements: { id: randomUUID(), channel: input.channel, storeKey: input.storeKey ?? 'default', externalOrderId: order.externalOrderId, status: order.status,
            createdAt, phoneHash, total: order.total, lines: JSON.stringify(order.lines), raw: JSON.stringify({ ...order, phone: undefined }), suspectId,
            importSource: input.source === 'api' ? 'api' : 'csv' }
        });
        if (meta?.rowCount) { imported += 1; if (suspectId) suspectedDuplicates += 1; }
      }
      return { imported, skipped: skipped.length, suspectedDuplicates, skippedOrders: skipped.map((order) => ({ externalOrderId: order.externalOrderId, missingSkus: order.missingSkus, duplicate: order.duplicate })) };
    },
    async setSyncJob({ channel, storeKey = 'default', enabled = true }) {
      if (!orderChannels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini tidak menerima order');
      if (enabled) {
        if (!config.marketplace.enabled || (config.marketplace.provider === 'custom' && !config.marketplace.adapterModule)) throw new AppError(503, 'MARKETPLACE_NOT_CONFIGURED', 'Aktifkan dan konfigurasi adapter marketplace sebelum menjadwalkan impor');
        const id = randomUUID();
        const [rows] = await db.query(`INSERT INTO marketplace_sync_jobs (id,channel,store_key,status,next_run_at)
          VALUES (:id,:channel,:storeKey,'idle',now()) ON CONFLICT (channel,store_key) DO UPDATE SET status='idle',next_run_at=now(),last_error=NULL,updated_at=now()
          RETURNING id,channel,store_key AS "storeKey",status,next_run_at AS "nextRunAt",last_success_at AS "lastSuccessAt",last_error AS "lastError"`, { replacements: { id, channel, storeKey } });
        return rows[0];
      }
      await db.query(`DELETE FROM marketplace_sync_jobs WHERE channel=:channel AND store_key=:storeKey`, { replacements: { channel, storeKey } });
      return { channel, storeKey, status: 'disabled' };
    },
    async listSyncJobs() {
      return db.query(`SELECT id,channel,store_key AS "storeKey",cursor_value AS cursor,status,next_run_at AS "nextRunAt",last_success_at AS "lastSuccessAt",last_error AS "lastError"
        FROM marketplace_sync_jobs ORDER BY channel,store_key`, { type: QueryTypes.SELECT });
    },
    async pullOrders({ channel, storeKey = 'default', cursor = null }) {
      if (!orderChannels.has(channel)) throw new AppError(400, 'INVALID_CHANNEL', 'Kanal ini tidak menerima order');
      const result = await adapter.marketplace.pullOrders({ channel, storeKey, cursor });
      const orders = Array.isArray(result) ? result : result?.orders;
      if (!Array.isArray(orders)) throw new AppError(502, 'INVALID_MARKETPLACE_RESPONSE', 'Adapter harus mengembalikan daftar orders');
      const csv = providerOrdersCsv(orders);
      const imported = csv.split('\n').length > 1 ? await this.importCsv({ channel, storeKey, csv, source: 'api' }) : { imported: 0, skipped: 0, suspectedDuplicates: 0 };
      for (const order of orders) {
        if (!order.orderId || !order.status) continue;
        await db.query(`UPDATE marketplace_imported_orders SET external_status=:status,updated_at=now()
          WHERE channel=:channel AND store_key=:storeKey AND external_order_id=:orderId AND external_status IS DISTINCT FROM :status`, {
          replacements: { channel, storeKey, orderId: String(order.orderId), status: String(order.status).slice(0,40).toLowerCase() }
        });
      }
      await db.query(`UPDATE marketplace_sync_jobs SET cursor_value=:cursor,status='idle',last_success_at=now(),last_error=NULL,next_run_at=now()+interval '5 minutes',updated_at=now()
        WHERE channel=:channel AND store_key=:storeKey`, { replacements: { cursor: result?.nextCursor ?? null, channel, storeKey } });
      return { ...imported, nextCursor: result?.nextCursor ?? null };
    },
    async runDueSyncJobs() {
      await db.query(`UPDATE marketplace_sync_jobs SET status='failed',next_run_at=now(),
        last_error='Recovered a sync job left running after worker interruption.',updated_at=now()
        WHERE status='running' AND updated_at<now()-interval '10 minutes'`);
      const due = await db.query(`UPDATE marketplace_sync_jobs SET status='running',updated_at=now()
        WHERE id IN (SELECT id FROM marketplace_sync_jobs WHERE status<>'running' AND next_run_at<=now() ORDER BY next_run_at LIMIT 20 FOR UPDATE SKIP LOCKED)
        RETURNING channel,store_key AS "storeKey",cursor_value AS cursor`, { type: QueryTypes.SELECT });
      for (const job of due) {
        try { await this.pullOrders(job); }
        catch (error) {
          await db.query(`UPDATE marketplace_sync_jobs SET status='failed',last_error=:error,next_run_at=now()+interval '2 minutes',updated_at=now() WHERE channel=:channel AND store_key=:storeKey`, {
            replacements: { error: String(error?.message ?? 'Marketplace import failed').slice(0,1000), channel: job.channel, storeKey: job.storeKey }
          });
        }
      }
      return due.length;
    },
    async listOrders({ channel, storeKey = 'default', limit = 100 }) {
      return db.query(`SELECT id,channel,store_key AS "storeKey",external_order_id AS "externalOrderId",external_status AS "status",order_created_at AS "createdAt",
        order_total AS "total",lines,suspected_duplicate_of AS "suspectedDuplicateOf",local_sale_id AS "localSaleId",import_source AS "source",imported_at AS "importedAt"
        FROM marketplace_imported_orders WHERE (:channel IS NULL OR channel=:channel) AND (:storeKey IS NULL OR store_key=:storeKey)
        ORDER BY imported_at DESC LIMIT :limit`, { replacements: { channel: channel ?? null, storeKey: storeKey ?? null, limit: Math.min(Math.max(Number(limit) || 100,1),500) }, type: QueryTypes.SELECT });
    }
  };
}

export const marketplaceOperationsService = createMarketplaceOperationsService();
