import { literal, Op } from 'sequelize';
import { Equipment, EquipmentCalibration } from '../config/models.js';
const plain = (record) => (record && typeof record.get === 'function' ? record.get({ plain: true }) : record);
const TODAY = literal('CURRENT_DATE');
const DUE_SOON_LIMIT = literal('CURRENT_DATE + 30');
/** Validity of a certificate: failed first, then by expiry relative to the database date (30-day warning window). */
const VALIDITY_WHERE = {
  failed: { result: 'failed' },
  expired: { result: { [Op.ne]: 'failed' }, expiresOn: { [Op.lt]: TODAY } },
  due_soon: { result: { [Op.ne]: 'failed' }, expiresOn: { [Op.gte]: TODAY, [Op.lte]: DUE_SOON_LIMIT } },
  valid: { result: { [Op.ne]: 'failed' }, expiresOn: { [Op.gt]: DUE_SOON_LIMIT } }
};
/** Equipment filter for the branch scope; `branchIds` null means every branch. */
const equipmentScope = (branchIds) => (branchIds ? { branchId: { [Op.in]: branchIds } } : {});
/** Data access for equipment calibration certificates. */
export class EquipmentCalibrationRepository {
  /** Rows carry the database date as `today` so validity is computed against the same clock as the filter. */
  async list({ validity, limit, branchIds }) {
    const rows = await EquipmentCalibration.findAll({
      attributes: { include: [[TODAY, 'today']] },
      where: validity === 'all' ? {} : VALIDITY_WHERE[validity],
      include: [{ model: Equipment, as: 'equipment', attributes: ['name', 'assetTag', 'category'], required: true, where: equipmentScope(branchIds) }],
      order: [['expiresOn', 'ASC'], [{ model: Equipment, as: 'equipment' }, 'name', 'ASC']],
      limit
    });
    return rows.map(plain);
  }
  async isActiveEquipmentInScope(id, branchIds) {
    return (await Equipment.count({ where: { id, active: true, ...equipmentScope(branchIds) } })) > 0;
  }
  async create(values) {
    return plain(await EquipmentCalibration.create(values));
  }
  /** True when the calibration exists and its equipment belongs to a visible branch. */
  async isInScope(id, branchIds) {
    const count = await EquipmentCalibration.count({
      where: { id },
      include: [{ model: Equipment, as: 'equipment', attributes: [], required: true, where: equipmentScope(branchIds) }]
    });
    return count > 0;
  }
  async update(id, values) {
    await EquipmentCalibration.update(values, { where: { id } });
  }
  async remove(id) {
    await EquipmentCalibration.destroy({ where: { id } });
  }
}
