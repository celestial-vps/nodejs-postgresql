import { config } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const PAGE_SIZE = 100;
const MAX_PAGES = 10;

const jakartaStart = (date) => new Date(`${date}T00:00:00+07:00`).toISOString();
const jakartaEnd = (date) => new Date(`${date}T23:59:59.999+07:00`).toISOString();

export function createXenditTransactionClient({
  secretKey = config.xenditSecretKey,
  fetchImpl = fetch
} = {}) {
  return {
    async listTransactions({ from, to }) {
      if (!secretKey) {
        throw new AppError(503, 'XENDIT_NOT_CONFIGURED', 'XENDIT_SECRET_KEY belum dikonfigurasi untuk rekonsiliasi');
      }
      const transactions = [];
      let afterId;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const url = new URL('https://api.xendit.co/transactions');
        url.searchParams.set('created', JSON.stringify({
          gte: jakartaStart(from),
          lte: jakartaEnd(to)
        }));
        url.searchParams.set('statuses', 'SUCCESS');
        url.searchParams.set('limit', String(PAGE_SIZE));
        if (afterId) url.searchParams.set('after_id', afterId);

        let response;
        try {
          response = await fetchImpl(url, {
            headers: {
              authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
              accept: 'application/json'
            },
            signal: AbortSignal.timeout(15000)
          });
        } catch {
          throw new AppError(502, 'XENDIT_API_UNAVAILABLE', 'Xendit transaction API tidak dapat dihubungi');
        }
        if (!response.ok) {
          throw new AppError(502, 'XENDIT_API_FAILED', `Xendit transaction API merespons HTTP ${response.status}`);
        }
        let result;
        try {
          result = await response.json();
        } catch {
          throw new AppError(502, 'XENDIT_INVALID_RESPONSE', 'Xendit transaction API mengembalikan JSON yang tidak valid');
        }
        if (!Array.isArray(result?.data) || typeof result.has_more !== 'boolean') {
          throw new AppError(502, 'XENDIT_INVALID_RESPONSE', 'Struktur response Xendit transaction API tidak valid');
        }
        transactions.push(...result.data);
        if (transactions.length > PAGE_SIZE * MAX_PAGES) {
          throw new AppError(413, 'XENDIT_RESULT_TOO_LARGE', 'Persempit rentang tanggal; hasil melebihi batas rekonsiliasi');
        }
        if (!result.has_more) return transactions;
        afterId = result.data.at(-1)?.id;
        if (!afterId) {
          throw new AppError(502, 'XENDIT_INVALID_PAGINATION', 'Xendit meminta halaman berikutnya tanpa transaction ID cursor');
        }
      }
      throw new AppError(413, 'XENDIT_RESULT_TOO_LARGE', 'Persempit rentang tanggal; hasil melebihi 1.000 transaksi');
    }
  };
}
