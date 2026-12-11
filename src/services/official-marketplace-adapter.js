import { createHmac } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { marketplaceOAuthService } from './marketplace-oauth-service.js';

const tiktokChannels = new Set(['tiktok_shop', 'tokopedia']);
const xmlEscape = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const money = (value) => Number(value ?? 0);
const amount = (value) => Number(typeof value === 'object' ? value.amount : value ?? 0);
const queryEntries = (value) => Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null).map(([key, entry]) => [key, String(entry)]));
const parseVariant = (value) => {
  const [parentId, variantId] = String(value ?? '').split(':', 2);
  return { parentId, variantId: variantId ?? '' };
};

async function request(url, { method = 'GET', headers = {}, body, signal, form = false } = {}) {
  const response = await fetch(url, {
    method, signal,
    headers: { accept: 'application/json', ...(body ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body } : {})
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) {
    const error = new AppError(response.status >= 500 ? 502 : 400, 'MARKETPLACE_API_ERROR', data.message ?? data.error_msg ?? `Marketplace merespons HTTP ${response.status}`);
    error.statusCode = response.status;
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }
  return data;
}

function appFor(channel) {
  const app = config.marketplace.applications?.[channel];
  if (!app?.appKey || !app?.appSecret) throw new AppError(503, 'MARKETPLACE_APP_NOT_CONFIGURED', `Kredensial aplikasi ${channel} belum dikonfigurasi`);
  return app;
}

function shopeeSign(app, path, timestamp, credentials) {
  const base = `${app.appKey}${path}${timestamp}${credentials.accessToken}${credentials.storeId}`;
  return createHmac('sha256', app.appSecret).update(base).digest('hex');
}

function tikTokSign(path, params, body, secret) {
  const source = `${secret}${path}${Object.keys(params).filter((key) => !['sign', 'access_token'].includes(key)).sort().map((key) => `${key}${params[key]}`).join('')}${body ?? ''}${secret}`;
  return createHmac('sha256', secret).update(source).digest('hex');
}

function lazadaSign(path, params, secret) {
  const source = path + Object.keys(params).filter((key) => key !== 'sign').sort().map((key) => `${key}${params[key]}`).join('');
  return createHmac('sha256', secret).update(source).digest('hex').toUpperCase();
}

export function createOfficialMarketplaceAdapter({ oauth = marketplaceOAuthService } = {}) {
  async function callShopee({ channel, storeKey, path, method = 'GET', params = {}, body = null, signal }) {
    const app = appFor(channel);
    const credentials = await oauth.getCredentials({ channel, storeKey });
    const timestamp = Math.floor(Date.now() / 1000);
    const query = new URLSearchParams({ partner_id: app.appKey, timestamp: String(timestamp), access_token: credentials.accessToken, shop_id: String(credentials.storeId), ...queryEntries(params) });
    query.set('sign', shopeeSign(app, path, timestamp, credentials));
    const result = await request(`${app.apiBaseUrl ?? 'https://partner.shopeemobile.com'}${path}?${query}`, {
      method, signal, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' }
    });
    if (result.error) throw new AppError(502, 'SHOPEE_API_ERROR', result.message ?? result.error);
    return result;
  }

  async function callTikTok({ channel, storeKey, path, method = 'GET', params = {}, body = null, signal }) {
    const app = appFor(channel);
    const credentials = await oauth.getCredentials({ channel, storeKey });
    if (!credentials.storeId || credentials.storeId === 'undefined') throw new AppError(409, 'TIKTOK_SHOP_CIPHER_MISSING', 'Tidak ditemukan shop_cipher; minta scope Shop Authorized Information lalu hubungkan ulang toko');
    const timestamp = Math.floor(Date.now() / 1000);
    const query = { app_key: app.appKey, timestamp, shop_cipher: credentials.storeId, ...params };
    query.sign = tikTokSign(path, query, body ? JSON.stringify(body) : '', app.appSecret);
    const result = await request(`${app.apiBaseUrl ?? 'https://open-api.tiktokglobalshop.com'}${path}?${new URLSearchParams(queryEntries(query))}`, {
      method, signal, body: body ? JSON.stringify(body) : undefined,
      headers: { 'x-tts-access-token': credentials.accessToken, 'content-type': 'application/json' }
    });
    if (Number(result.code) !== 0) throw new AppError(502, 'TIKTOK_API_ERROR', result.message ?? `TikTok Shop code ${result.code}`);
    return result;
  }

  async function callLazada({ channel, storeKey, path, params = {}, payload = null, signal }) {
    const app = appFor(channel);
    const credentials = await oauth.getCredentials({ channel, storeKey });
    const signed = { app_key: app.appKey, timestamp: String(Date.now()), sign_method: 'sha256', access_token: credentials.accessToken, ...params };
    if (payload !== null) signed.payload = payload;
    signed.sign = lazadaSign(path, signed, app.appSecret);
    const base = app.apiBaseUrl ?? 'https://api.lazada.co.id/rest';
    const { payload: _bodyPayload, ...queryParams } = signed;
    const url = `${base}${path}?${new URLSearchParams(queryEntries(queryParams))}`;
    const result = await request(url, {
      method: payload === null ? 'GET' : 'POST', signal,
      ...(payload !== null ? { body: new URLSearchParams({ payload }).toString(), form: true } : {})
    });
    if (result.code && String(result.code) !== '0') throw new AppError(502, 'LAZADA_API_ERROR', result.message ?? result.code);
    return result;
  }

  async function shopeeOrders(input) {
    const { channel, storeKey, cursor, signal } = input;
    const now = Math.floor(Date.now() / 1000);
    const [cursorFrom, cursorValue] = String(cursor ?? '').startsWith('shopee:') ? String(cursor).slice(7).split(':', 2) : [];
    const from = Number(cursorFrom) || now - 60 * 60 * 24 * 7;
    const list = await callShopee({ channel, storeKey, path: '/api/v2/order/get_order_list', params: { time_range_field: 'create_time', time_from: from, time_to: now, page_size: 100, ...(cursorValue ? { cursor: cursorValue } : {}) }, signal });
    const orderList = list.response?.order_list ?? [];
    if (!orderList.length) return { orders: [], nextCursor: null };
    const details = await callShopee({ channel, storeKey, path: '/api/v2/order/get_order_detail', params: { order_sn_list: orderList.map((order) => order.order_sn).join(','), response_optional_fields: 'item_list,total_amount,recipient_address,buyer_user_id' }, signal });
    const orders = (details.response?.order_list ?? []).map((order) => ({
      orderId: order.order_sn, status: order.order_status?.toLowerCase() ?? 'pending', createdAt: order.create_time ? new Date(order.create_time * 1000).toISOString() : null,
      buyerPhone: order.recipient_address?.phone ?? '', total: money(order.total_amount),
      lines: (order.item_list ?? []).map((line) => ({ sku: line.model_sku || line.item_sku || String(line.item_id), quantity: Number(line.model_quantity ?? line.quantity ?? 1), unitPrice: amount(line.model_discounted_price ?? line.discounted_price ?? line.model_original_price ?? line.original_price) }))
    })).filter((order) => order.lines.length);
    const nextCursor = list.response?.more && list.response?.next_cursor ? `shopee:${from}:${list.response.next_cursor}` : null;
    return { orders, nextCursor };
  }

  async function tiktokOrders(input) {
    const { channel, storeKey, cursor, signal } = input;
    const now = Math.floor(Date.now() / 1000);
    const pageToken = String(cursor ?? '').startsWith('tiktok:') ? String(cursor).slice(7) : null;
    const from = now - 60 * 60 * 24 * 7;
    const version = appFor(channel).orderApiVersion ?? '202309';
    const path = `/order/${version}/orders/search`;
    const result = await callTikTok({ channel, storeKey, path, method: 'POST', params: { page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) }, body: { create_time_ge: from, create_time_le: now }, signal });
    if (Number(result.code) !== 0) throw new AppError(502, 'TIKTOK_API_ERROR', result.message ?? `TikTok Shop code ${result.code}`);
    const orders = (result.data?.orders ?? []).map((order) => ({
      orderId: String(order.id ?? order.order_id), status: String(order.status ?? 'pending').toLowerCase(), createdAt: order.create_time ? new Date(Number(order.create_time) * 1000).toISOString() : null,
      buyerPhone: order.recipient_address?.phone_number ?? '', total: amount(order.payment?.total_amount ?? order.payment?.total_amount_value ?? order.total_amount),
      lines: (order.line_items ?? []).map((line) => ({ sku: line.seller_sku || line.sku_name || String(line.sku_id), quantity: Number(line.quantity ?? 1), unitPrice: amount(line.sale_price ?? line.original_price ?? line.price) }))
    })).filter((order) => order.lines.length);
    return { orders, nextCursor: result.data?.next_page_token ? `tiktok:${result.data.next_page_token}` : null };
  }

  async function lazadaOrders(input) {
    const { channel, storeKey, cursor, signal } = input;
    const now = new Date();
    const offset = String(cursor ?? '').startsWith('lazada:') ? Number(String(cursor).slice(7)) || 0 : 0;
    const after = new Date(now.getTime() - 7 * 86400000).toISOString();
    const response = await callLazada({ channel, storeKey, path: '/orders/get', params: { created_after: after, created_before: now.toISOString(), limit: 100, offset }, signal });
    const orderList = response.data?.orders ?? response.orders ?? [];
    const orders = [];
    for (const item of orderList) {
      const orderId = String(item.order_id);
      const details = await callLazada({ channel, storeKey, path: '/orders/items/get', params: { order_ids: JSON.stringify([orderId]) }, signal });
      const lines = (details.data?.order_items ?? details.order_items ?? []).map((line) => ({ sku: line.shop_sku || line.seller_sku || String(line.sku_id), quantity: Number(line.quantity ?? line.item_count ?? 1), unitPrice: amount(line.paid_price ?? line.item_price ?? line.unit_price) }));
      if (lines.length) orders.push({ orderId, status: String(item.statuses?.[0] ?? item.status ?? 'pending').toLowerCase(), createdAt: item.created_at ?? null, buyerPhone: '', total: amount(item.price), lines });
    }
    return { orders, nextCursor: orderList.length === 100 ? `lazada:${offset + orderList.length}` : null };
  }

  return {
    async publishProduct(input) {
      const channel = input.channel;
      if (input.listingPayload) {
        const listing = input.listingPayload;
        if (channel === 'shopee') {
          return callShopee({ ...input, path: '/api/v2/product/add_item', method: 'POST', body: {
            ...listing, item_name: listing.item_name ?? input.product.name, item_sku: input.sku,
            description: listing.description ?? input.product.description ?? '', original_price: Number(input.price), stock: Number(input.quantity)
          } });
        }
        if (tiktokChannels.has(channel)) {
          const app = appFor(channel);
          const version = app.productApiVersion ?? '202309';
          const skus = Array.isArray(listing.skus) && listing.skus.length ? listing.skus : [{}];
          if (!app.warehouseId && skus.some((sku) => !sku.inventory?.length)) throw new AppError(400, 'TIKTOK_WAREHOUSE_REQUIRED', 'Isi warehouseId pada konfigurasi aplikasi TikTok Shop untuk menerbitkan SKU dengan stok');
          return callTikTok({ ...input, path: `/product/${version}/products`, method: 'POST', body: {
            ...listing, title: listing.title ?? input.product.name, description: listing.description ?? input.product.description ?? '',
            skus: skus.map((sku) => ({ ...sku, seller_sku: sku.seller_sku ?? input.sku, price: sku.price ?? { amount: Number(input.price).toFixed(2), currency: 'IDR' }, inventory: sku.inventory ?? [{ warehouse_id: app.warehouseId, quantity: Number(input.quantity) }] }))
          } });
        }
        if (channel === 'lazada') return callLazada({ ...input, path: '/product/create', payload: JSON.stringify({ Request: { Product: { ...listing, Attributes: { ...(listing.Attributes ?? {}), name: listing.Attributes?.name ?? input.product.name, description: listing.Attributes?.description ?? input.product.description ?? '' }, Skus: listing.Skus ?? { Sku: [{ SellerSku: input.sku, price: Number(input.price), quantity: Number(input.quantity) }] } } } }) });
        throw new AppError(501, 'MARKETPLACE_LISTING_UNSUPPORTED', `Pembuatan listing belum tersedia untuk ${channel}`);
      }
      if (channel === 'shopee') {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        if (!/^\d+$/.test(parentId)) throw new AppError(400, 'SHOPEE_ITEM_ID_REQUIRED', 'Isi ID item Shopee pada ID variasi dengan format itemId:modelId');
        return callShopee({ ...input, path: '/api/v2/product/update_price', method: 'POST', body: { item_id: Number(parentId), price_list: [{ model_id: Number(variantId || 0), original_price: Number(input.price) }] } });
      }
      if (tiktokChannels.has(channel)) {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        if (!parentId || !variantId) throw new AppError(400, 'TIKTOK_PRODUCT_SKU_REQUIRED', 'Isi ID variasi dengan format productId:skuId');
        const version = appFor(channel).productApiVersion ?? '202309';
        return callTikTok({ ...input, path: `/product/${version}/products/${encodeURIComponent(parentId)}/prices/update`, method: 'POST', body: { skus: [{ id: variantId, price: { amount: Number(input.price).toFixed(2), currency: 'IDR' } }] } });
      }
      if (channel === 'lazada') {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        if (!parentId || !variantId) throw new AppError(400, 'LAZADA_ITEM_SKU_REQUIRED', 'Isi ID variasi dengan format itemId:skuId');
        const payload = `<Request><Product><Skus><Sku><ItemId>${xmlEscape(parentId)}</ItemId><SkuId>${xmlEscape(variantId)}</SkuId><Price>${Number(input.price).toFixed(2)}</Price></Sku></Skus></Product></Request>`;
        return callLazada({ ...input, path: '/product/price_quantity/update', payload });
      }
      throw new AppError(501, 'MARKETPLACE_PUBLISH_UNSUPPORTED', `Publikasi listing belum tersedia untuk ${channel}; kanal ini hanya mendukung sinkronisasi lewat adapter khusus`);
    },
    async syncInventory(input) {
      const channel = input.channel;
      const quantity = Math.max(0, Math.floor(Number(input.quantity)));
      if (channel === 'shopee') {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        if (!/^\d+$/.test(parentId)) throw new AppError(400, 'SHOPEE_ITEM_ID_REQUIRED', 'Isi ID item Shopee pada ID variasi dengan format itemId:modelId');
        return callShopee({ ...input, path: '/api/v2/product/update_stock', method: 'POST', body: { item_id: Number(parentId), stock_list: [{ model_id: Number(variantId || 0), seller_stock: [{ stock: quantity }] }] } });
      }
      if (tiktokChannels.has(channel)) {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        const app = appFor(channel);
        if (!parentId || !variantId || !app.warehouseId) throw new AppError(400, 'TIKTOK_INVENTORY_MAPPING_REQUIRED', 'Isi productId:skuId pada ID variasi dan warehouseId pada konfigurasi aplikasi TikTok Shop');
        const version = app.productApiVersion ?? '202309';
        return callTikTok({ ...input, path: `/product/${version}/products/${encodeURIComponent(parentId)}/inventory/update`, method: 'POST', body: { sku_warehouse_stock_update_mode: 'INCREMENTAL', skus: [{ id: variantId, inventory: [{ warehouse_id: app.warehouseId, quantity }] }] } });
      }
      if (channel === 'lazada') {
        const { parentId, variantId } = parseVariant(input.externalVariantId);
        if (!parentId || !variantId) throw new AppError(400, 'LAZADA_ITEM_SKU_REQUIRED', 'Isi ID variasi dengan format itemId:skuId');
        const payload = `<Request><Product><Skus><Sku><ItemId>${xmlEscape(parentId)}</ItemId><SkuId>${xmlEscape(variantId)}</SkuId><Quantity>${quantity}</Quantity></Sku></Skus></Product></Request>`;
        return callLazada({ ...input, path: '/product/price_quantity/update', payload });
      }
      throw new AppError(501, 'MARKETPLACE_INVENTORY_UNSUPPORTED', `Sinkronisasi stok langsung belum tersedia untuk ${channel}`);
    },
    async pullOrders(input) {
      if (input.channel === 'shopee') return shopeeOrders(input);
      if (tiktokChannels.has(input.channel)) return tiktokOrders(input);
      if (input.channel === 'lazada') return lazadaOrders(input);
      throw new AppError(501, 'MARKETPLACE_ORDERS_UNSUPPORTED', `Impor order langsung belum tersedia untuk ${input.channel}`);
    },
    async acknowledgeOrder(input) {
      throw new AppError(501, 'MARKETPLACE_ACKNOWLEDGE_UNSUPPORTED', `Konfirmasi status order ${input.channel} memerlukan transisi fulfillment khusus provider`);
    }
  };
}

export const officialMarketplaceAdapter = createOfficialMarketplaceAdapter();
