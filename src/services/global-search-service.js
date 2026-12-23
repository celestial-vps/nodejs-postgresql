import { AppError } from '../utils/errors.js';
import { GlobalSearchRepository } from '../repositories/global-search-repository.js';

export function createGlobalSearchService({ db } = {}) {
  const sqlRepository = new GlobalSearchRepository(db);
  return {
    async search(rawQuery) {
      const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
      if (query.length < 2 || query.length > 100) {
        throw new AppError(400, 'INVALID_SEARCH_QUERY', 'Kata pencarian harus berisi 2-100 karakter');
      }

      const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
      return sqlRepository.statement({ pattern });
    }
  };
}

export const globalSearchService = createGlobalSearchService();
