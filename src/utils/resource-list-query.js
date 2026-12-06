import { Op } from 'sequelize';

export function searchWhere(search, fields) {
  if (!search) return {};
  const escaped = search.replace(/[\\%_]/g, '\\$&');
  const value = `%${escaped}%`;
  return {
    [Op.or]: fields.map((field) => ({
      [field]: { [Op.iLike]: value }
    }))
  };
}

export function pageOptions({ page, limit }) {
  return { limit, offset: (page - 1) * limit };
}

export function pagedResult({ rows, count }, { page, limit }) {
  return {
    data: rows,
    pagination: { page, limit, total: count }
  };
}
