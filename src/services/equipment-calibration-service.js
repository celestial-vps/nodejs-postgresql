import { EquipmentCalibrationRepository } from '../repositories/equipment-calibration-repository.js';
import { AppError } from '../utils/errors.js';
const DUE_SOON_DAYS = 30;
const DAY_MS = 86400000;
/** null when the user may see every branch (an admin without branch assignments). */
const visibleBranches = (user, branchIds) => (user.role === 'admin' && !branchIds.length ? null : branchIds);
const isoDate = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
export function calibrationValidity({ result, expiresOn }, today) {
  if (result === 'failed') return 'failed';
  const days = daysBetween(today, expiresOn);
  if (days < 0) return 'expired';
  return days <= DUE_SOON_DAYS ? 'due_soon' : 'valid';
}
const calibrationDto = (row) => {
  const today = isoDate(row.today);
  return {
    id: row.id,
    equipmentId: row.equipmentId,
    equipmentName: row.equipment.name,
    assetTag: row.equipment.assetTag,
    category: row.equipment.category,
    certificateNumber: row.certificateNumber,
    provider: row.provider,
    calibratedOn: row.calibratedOn,
    expiresOn: row.expiresOn,
    result: row.result,
    documentReference: row.documentReference,
    notes: row.notes,
    daysUntilExpiry: Math.max(daysBetween(today, row.expiresOn), 0),
    validity: calibrationValidity(row, today)
  };
};
const editableFields = ({ equipmentId, certificateNumber, provider, calibratedOn, expiresOn, result, documentReference, notes }) =>
  ({ equipmentId, certificateNumber, provider, calibratedOn, expiresOn, result, documentReference, notes });
export function createEquipmentCalibrationService(repository = new EquipmentCalibrationRepository()) {
  return {
    async list({ validity, limit }, user, branchIds = []) {
      return (await repository.list({ validity, limit, branchIds: visibleBranches(user, branchIds) })).map(calibrationDto);
    },
    async create(body, user, branchIds = []) {
      if (!await repository.isActiveEquipmentInScope(body.equipmentId, visibleBranches(user, branchIds))) {
        throw new AppError(404, 'EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan atau berada di luar cakupan akses');
      }
      const row = await repository.create({ ...editableFields(body), createdBy: user.id });
      return { id: row.id };
    },
    /** Both the current and the new equipment must be in the user's branches. */
    async update(id, body, user, branchIds = []) {
      const scope = visibleBranches(user, branchIds);
      if (!await repository.isInScope(id, scope) || !await repository.isActiveEquipmentInScope(body.equipmentId, scope)) {
        throw new AppError(404, 'CALIBRATION_NOT_FOUND', 'Sertifikat kalibrasi tidak ditemukan atau di luar cakupan akses');
      }
      await repository.update(id, editableFields(body));
      return { id };
    },
    async remove(id, user, branchIds = []) {
      if (!await repository.isInScope(id, visibleBranches(user, branchIds))) {
        throw new AppError(404, 'CALIBRATION_NOT_FOUND', 'Sertifikat kalibrasi tidak ditemukan');
      }
      await repository.remove(id);
      return { deleted: true };
    }
  };
}
export const equipmentCalibrationService = createEquipmentCalibrationService();
