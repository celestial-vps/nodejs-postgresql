import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AppError } from '../utils/errors.js';

export function createGlobalSearchService({ db = sequelize } = {}) {
  return {
    async search(rawQuery) {
      const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
      if (query.length < 2 || query.length > 100) {
        throw new AppError(400, 'INVALID_SEARCH_QUERY', 'Kata pencarian harus berisi 2-100 karakter');
      }

      const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
      return db.query(`
        SELECT *
        FROM (
          SELECT 'product'::text AS type, p.id, p.name AS title, p.sku AS reference,
            p.category AS detail, '/admin/products'::text AS path, p.updated_at AS "updatedAt"
          FROM products p
          WHERE p.active = true AND (p.name ILIKE :pattern ESCAPE E'\\\\'
            OR p.sku ILIKE :pattern ESCAPE E'\\\\' OR p.barcode ILIKE :pattern ESCAPE E'\\\\')
          UNION ALL
          SELECT 'sale', s.id, 'Transaksi ' || left(s.id::text, 8), s.payment_reference,
            s.status::text, '/admin/reports/sales', s.created_at
          FROM sales s
          WHERE s.id::text ILIKE :pattern ESCAPE E'\\\\'
            OR COALESCE(s.payment_reference, '') ILIKE :pattern ESCAPE E'\\\\'
          UNION ALL
          SELECT 'customer', c.id, c.name, c.customer_code,
            COALESCE(c.company_name, c.customer_type, 'Pelanggan'),
            '/admin/customers', c.updated_at
          FROM customers c
          WHERE c.active = true AND (c.name ILIKE :pattern ESCAPE E'\\\\'
            OR COALESCE(c.customer_code, '') ILIKE :pattern ESCAPE E'\\\\'
            OR COALESCE(c.company_name, '') ILIKE :pattern ESCAPE E'\\\\')
          UNION ALL
          SELECT 'supplier', v.id, v.name, v.email, 'Supplier',
            '/admin/vendors', v.updated_at
          FROM vendors v
          WHERE v.active = true AND (v.name ILIKE :pattern ESCAPE E'\\\\'
            OR COALESCE(v.email, '') ILIKE :pattern ESCAPE E'\\\\')
          UNION ALL
          SELECT 'journal', j.id, j.description, j.source_type,
            to_char(j.entry_date, 'YYYY-MM-DD'), '/admin/accounting/journals', j.created_at
          FROM accounting_journals j
          WHERE j.description ILIKE :pattern ESCAPE E'\\\\'
            OR COALESCE(j.source_type, '') ILIKE :pattern ESCAPE E'\\\\'
            OR j.source_id::text ILIKE :pattern ESCAPE E'\\\\'
        ) results
        ORDER BY "updatedAt" DESC
        LIMIT 30`, {
        replacements: { pattern },
        type: QueryTypes.SELECT
      });
    }
  };
}

export const globalSearchService = createGlobalSearchService();
