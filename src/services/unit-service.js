import { AppError } from '../utils/errors.js';
import { UnitDataRepository } from '../repositories/unit-data-repository.js';
import { records } from '../repositories/record-repository.js';
const dataRepository = new UnitDataRepository();

const plain = (row) => row?.get({ plain: true });

export const unitService = {
  async list() {
    const rows = await dataRepository.listUnitOfMeasureFindAll();
    return rows.map(plain);
  },
  async create(input) {
    try {
      return plain(await dataRepository.createUnitOfMeasureCreate(input));
    } catch (error) {
      if (dataRepository.createCondition(error)) throw new AppError(409, 'UNIT_CODE_EXISTS', 'Kode satuan sudah digunakan');
      throw error;
    }
  },
  async update(id, input) {
    const row = await dataRepository.updateUnitOfMeasureFindByPk(id);
    if (!row) throw new AppError(404, 'UNIT_NOT_FOUND', 'Satuan tidak ditemukan');
    try {
      await records.update(row, { ...input, ...(input.code ? { code: input.code.trim().toLowerCase() } : {}), ...(input.name ? { name: input.name.trim() } : {}), ...(input.dimension ? { dimension: input.dimension.trim().toLowerCase() } : {}) });
      return plain(row);
    } catch (error) {
      if (dataRepository.updateCondition(error)) throw new AppError(409, 'UNIT_CODE_EXISTS', 'Kode satuan sudah digunakan');
      throw error;
    }
  },
  async deactivate(id) {
    const row = await dataRepository.deactivateUnitOfMeasureFindByPk(id);
    if (!row) throw new AppError(404, 'UNIT_NOT_FOUND', 'Satuan tidak ditemukan');
    await records.update(row, { active: false });
  },
  async listConversions() {
    const rows = await dataRepository.listConversionsUnitConversionFindAll();
    const ids = [...new Set(rows.flatMap((row) => [row.fromUnitId, row.toUnitId]))];
    const units = await dataRepository.listConversionsUnitOfMeasureFindAll(ids);
    const byId = new Map(units.map((unit) => [String(unit.id), plain(unit)]));
    return rows.map((row) => ({ ...plain(row), fromUnit: byId.get(String(row.fromUnitId)), toUnit: byId.get(String(row.toUnitId)) }));
  },
  async createConversion(input) {
    const [from, to] = await Promise.all([dataRepository.createConversionUnitOfMeasureFindByPk(input), dataRepository.createConversionUnitOfMeasureFindByPk2(input)]);
    if (!from || !to || !from.active || !to.active) throw new AppError(400, 'UNIT_INACTIVE', 'Pilih satuan yang aktif');
    if (from.id === to.id) throw new AppError(400, 'UNIT_CONVERSION_SAME_UNIT', 'Satuan asal dan tujuan harus berbeda');
    if (from.dimension !== to.dimension) throw new AppError(400, 'UNIT_DIMENSION_MISMATCH', 'Konversi hanya dapat dibuat untuk jenis satuan yang sama');
    try {
      const row = await dataRepository.createConversionUnitConversionCreate(input);
      return { ...plain(row), fromUnit: plain(from), toUnit: plain(to) };
    } catch (error) {
      if (dataRepository.createConversionCondition(error)) throw new AppError(409, 'UNIT_CONVERSION_EXISTS', 'Konversi satuan tersebut sudah terdaftar');
      throw error;
    }
  },
  async deleteConversion(id) {
    const row = await dataRepository.deleteConversionUnitConversionFindByPk(id);
    if (!row) throw new AppError(404, 'UNIT_CONVERSION_NOT_FOUND', 'Konversi satuan tidak ditemukan');
    await records.destroy(row);
  }
};
