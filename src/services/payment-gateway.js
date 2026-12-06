import { pathToFileURL } from 'node:url';
import { config } from '../config/env.js';
import { toCents } from '../utils/money.js';

function invoiceResult(invoice) {
  if (!invoice || typeof invoice !== 'object') {
    throw new Error('Xendit returned an invalid invoice response');
  }
  if (invoice.status === 'PAID') {
    return { success: true, reference: invoice.id };
  }
  if (invoice.status === 'EXPIRED' || invoice.status === 'FAILED') {
    return { success: false, reason: `Xendit invoice ${invoice.status.toLowerCase()}` };
  }
  if (typeof invoice.invoice_url !== 'string' || typeof invoice.id !== 'string') {
    throw new Error('Xendit response did not contain an invoice URL and ID');
  }
  return {
    pending: true,
    paymentUrl: invoice.invoice_url,
    reference: invoice.id
  };
}

export function createXenditPaymentGateway({
  secretKey = config.xenditSecretKey,
  fetchImpl = fetch
} = {}) {
  if (!secretKey) throw new Error('XENDIT_SECRET_KEY is required for the Xendit payment gateway');
  const authorization = `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;

  async function request(url, options = {}) {
    const response = await fetchImpl(url, {
      ...options,
      headers: {
        authorization,
        ...(options.headers ?? {})
      },
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      throw Object.assign(new Error(`Xendit API request failed with HTTP ${response.status}`), {
        code: `XENDIT_HTTP_${response.status}`,
        status: response.status
      });
    }
    return response.json();
  }

  async function findExistingInvoice(saleId) {
    const url = new URL('https://api.xendit.co/v2/invoices');
    url.searchParams.set('external_id', saleId);
    const result = await request(url);
    if (Array.isArray(result)) return result[0] ?? null;
    if (Array.isArray(result.data)) return result.data[0] ?? null;
    return result;
  }

  return {
    async charge({ saleId, amount, payerEmail }) {
      const cents = toCents(String(amount));
      if (cents % 100 !== 0) {
        throw Object.assign(new Error('Xendit IDR invoices require a whole-rupiah sale total'), {
          code: 'XENDIT_INVALID_AMOUNT'
        });
      }

      const existing = await findExistingInvoice(saleId);
      if (existing) return invoiceResult(existing);

      try {
        const invoice = await request('https://api.xendit.co/v2/invoices', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            external_id: saleId,
            amount: cents / 100,
            currency: 'IDR',
            invoice_duration: 86400,
            description: `POS sale ${saleId}`,
            ...(payerEmail ? { payer_email: payerEmail } : {})
          })
        });
        return invoiceResult(invoice);
      } catch (error) {
        if (error.status !== 400 && error.status !== 409) throw error;
        const duplicate = await findExistingInvoice(saleId);
        if (duplicate) return invoiceResult(duplicate);
        throw error;
      }
    }
  };
}

export async function createPaymentGateway() {
  if (config.PAYMENT_PROVIDER === 'mock') {
    return {
      async charge({ saleId, amount }) {
        const failure = Math.random() < config.MOCK_PAYMENT_FAILURE_RATE;
        return failure
          ? { success: false, reason: 'Mock payment declined' }
          : { success: true, reference: `mock-${saleId}-${amount}` };
      }
    };
  }
  if (config.PAYMENT_PROVIDER === 'xendit') return createXenditPaymentGateway();
  const moduleUrl = config.PAYMENT_ADAPTER_MODULE.startsWith('file:')
    ? config.PAYMENT_ADAPTER_MODULE
    : pathToFileURL(config.PAYMENT_ADAPTER_MODULE).href;
  const adapter = await import(moduleUrl);
  if (typeof adapter.createPaymentGateway !== 'function') {
    throw new Error('Custom payment adapter must export createPaymentGateway()');
  }
  const gateway = await adapter.createPaymentGateway();
  if (typeof gateway.charge !== 'function') throw new Error('Payment adapter must implement charge()');
  return gateway;
}
