import { randomUUID } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { UnitConversion, UnitOfMeasure } from '../config/models.js';
import { AppError } from '../utils/errors.js';

const plain = (row) => row?.get({ plain: true });

export const unitService = {
  async list() {
    const rows = await UnitOfMeasure.findAll({ order: [['dimension', 'ASC'], ['name', 'ASC']] });
    return rows.map(plain);
  },
  async create(input) {
    try {
      return plain(await UnitOfMeasure.create({ id: randomUUID(), ...input, code: input.code.trim().toLowerCase(), name: input.name.trim(), dimension: input.dimension.trim().toLowerCase() }));
    } catch (error) {
      if (error instanceof UniqueConstraintError) throw new AppError(409, 'UNIT_CODE_EXISTS', 'Kode satuan sudah digunakan');
      throw error;
    }
  },
  async update(id, input) {
    const row = await UnitOfMeasure.findByPk(id);
    if (!row) throw new AppError(404, 'UNIT_NOT_FOUND', 'Satuan tidak ditemukan');
    try {
      await row.update({ ...input, ...(input.code ? { code: input.code.trim().toLowerCase() } : {}), ...(input.name ? { name: input.name.trim() } : {}), ...(input.dimension ? { dimension: input.dimension.trim().toLowerCase() } : {}) });
      return plain(row);
    } catch (error) {
      if (error instanceof UniqueConstraintError) throw new AppError(409, 'UNIT_CODE_EXISTS', 'Kode satuan sudah digunakan');
      throw error;
    }
  },
  async deactivate(id) {
    const row = await UnitOfMeasure.findByPk(id);
    if (!row) throw new AppError(404, 'UNIT_NOT_FOUND', 'Satuan tidak ditemukan');
    await row.update({ active: false });
  },
  async listConversions() {
    const rows = await UnitConversion.findAll({ order: [['createdAt', 'DESC']] });
    const ids = [...new Set(rows.flatMap((row) => [row.fromUnitId, row.toUnitId]))];
    const units = await UnitOfMeasure.findAll({ where: { id: ids } });
    const byId = new Map(units.map((unit) => [String(unit.id), plain(unit)]));
    return rows.map((row) => ({ ...plain(row), fromUnit: byId.get(String(row.fromUnitId)), toUnit: byId.get(String(row.toUnitId)) }));
  },
  async createConversion(input) {
    const [from, to] = await Promise.all([UnitOfMeasure.findByPk(input.fromUnitId), UnitOfMeasure.findByPk(input.toUnitId)]);
    if (!from || !to || !from.active || !to.active) throw new AppError(400, 'UNIT_INACTIVE', 'Pilih satuan yang aktif');
    if (from.id === to.id) throw new AppError(400, 'UNIT_CONVERSION_SAME_UNIT', 'Satuan asal dan tujuan harus berbeda');
    if (from.dimension !== to.dimension) throw new AppError(400, 'UNIT_DIMENSION_MISMATCH', 'Konversi hanya dapat dibuat untuk jenis satuan yang sama');
    try {
      const row = await UnitConversion.create({ id: randomUUID(), ...input });
      return { ...plain(row), fromUnit: plain(from), toUnit: plain(to) };
    } catch (error) {
      if (error instanceof UniqueConstraintError) throw new AppError(409, 'UNIT_CONVERSION_EXISTS', 'Konversi satuan tersebut sudah terdaftar');
      throw error;
    }
  },
  async deleteConversion(id) {
    const row = await UnitConversion.findByPk(id);
    if (!row) throw new AppError(404, 'UNIT_CONVERSION_NOT_FOUND', 'Konversi satuan tidak ditemukan');
    await row.destroy();
  }
};
