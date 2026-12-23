import { config } from '../config/env.js';

export async function extractSupplierInvoiceText(file, fetchImpl = fetch) {
  if (!config.googleVisionApiKey || !file?.buffer || !file.mimetype.startsWith('image/')) {
    return { text: null, provider: 'manual', error: null };
  }
  try {
    const response = await fetchImpl(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(config.googleVisionApiKey)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ requests: [{ image: { content: file.buffer.toString('base64') }, features: [{ type: 'DOCUMENT_TEXT_DETECTION', maxResults: 1 }] }] })
    });
    const result = await response.json().catch(() => ({}));
    const annotation = result.responses?.[0];
    if (!response.ok || annotation?.error) return { text: null, provider: 'manual', error: 'OCR provider gagal; isi data tagihan secara manual.' };
    return { text: String(annotation?.fullTextAnnotation?.text ?? '').trim().slice(0, 30000), provider: 'google_vision', error: null };
  } catch {
    return { text: null, provider: 'manual', error: 'OCR tidak tersedia; isi data tagihan secara manual.' };
  }
}
