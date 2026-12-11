import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import * as productService from './product-service.js';

export const productImageSearchService = {
  async search({ image, isAdmin = false }) {
    if (!image?.buffer?.length) throw new AppError(400, 'IMAGE_REQUIRED', 'Pilih foto produk untuk memulai pencarian');
    if (!config.googleVisionApiKey) throw new AppError(503, 'IMAGE_SEARCH_NOT_CONFIGURED', 'Pencarian foto belum dikonfigurasi');
    const response = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(config.googleVisionApiKey)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ image: { content: image.buffer.toString('base64') }, features: [
        { type: 'LABEL_DETECTION', maxResults: 8 }, { type: 'TEXT_DETECTION', maxResults: 1 }
      ] }] }),
      signal: AbortSignal.timeout(15000), redirect: 'error'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.responses?.[0]?.error) {
      throw new AppError(502, 'IMAGE_SEARCH_PROVIDER_ERROR', 'Layanan pencarian foto gagal memproses gambar');
    }
    const annotation = result.responses?.[0] ?? {};
    const labels = (annotation.labelAnnotations ?? []).map((item) => ({ text: item.description, score: Number(item.score ?? 0) }))
      .filter((item) => item.text && item.score >= 0.35);
    const ocrText = String(annotation.fullTextAnnotation?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const terms = [...new Set([...ocrText.split(/[^\p{L}\p{N}-]+/u), ...labels.map((item) => item.text)])]
      .map((term) => term.trim()).filter((term) => term.length >= 3).slice(0, 8);
    if (!terms.length) return { queryTerms: [], labels, products: [] };
    const results = await Promise.all(terms.slice(0, 5).map((search) => productService.listProducts({ page: 1, limit: 8, search }, isAdmin)));
    const unique = new Map();
    for (const page of results) for (const product of page.data) unique.set(product.id, product);
    return { queryTerms: terms, labels, products: [...unique.values()].slice(0, 20).map((product) => ({
      id: product.id, name: product.name, sku: product.sku, category: product.category,
      salePrice: product.salePrice, imageUrl: product.imageUrl, stock: product.stock
    })) };
  }
};
