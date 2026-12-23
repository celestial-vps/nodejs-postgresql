import { AppError } from './errors.js';

// Indonesian taxpayer identifiers (PMK 112/2022):
// - NPWP: 16 digits (current format; for individuals it equals the NIK) or 15 digits (legacy format).
// - NIK: 16-digit national identity number.
// - NITKU: 22 digits = 16-digit NPWP/NIK + 6-digit place-of-business code.
// Values are accepted with dots, dashes or spaces and stored as digits only.

export const TAX_IDENTITY_FIELDS = ['npwp', 'nik', 'nitku', 'taxName', 'taxAddress', 'isPkp'];

export function digitsOnly(value) {
  if (value === null || value === undefined) return value;
  return String(value).replace(/[\s.\-]/g, '');
}

/** Returns an error message, or null when the identity is valid. Empty strings count as "not provided". */
export function taxIdentityError({ npwp, nik, nitku } = {}) {
  if (npwp && !/^\d{15}$|^\d{16}$/.test(npwp)) return 'NPWP harus 15 digit (format lama) atau 16 digit';
  if (nik && !/^\d{16}$/.test(nik)) return 'NIK harus 16 digit';
  if (nik && /^0+$/.test(nik)) return 'NIK tidak valid';
  if (nitku) {
    if (!/^\d{22}$/.test(nitku)) return 'NITKU harus 22 digit (NPWP 16 digit + 6 digit kode tempat usaha)';
    const base = npwp && npwp.length === 16 ? npwp : nik;
    if (!base) return 'NITKU memerlukan NPWP 16 digit atau NIK';
    if (!nitku.startsWith(base)) return 'NITKU harus diawali NPWP 16 digit atau NIK yang sama';
  }
  return null;
}

/** Picks the tax fields from a validated request; '' becomes null so a field can be cleared. */
export function taxIdentityValues(input) {
  const values = {};
  for (const field of TAX_IDENTITY_FIELDS) {
    if (input[field] === undefined) continue;
    values[field] = field === 'isPkp' ? Boolean(input[field]) : (input[field] === '' ? null : input[field]);
  }
  return values;
}

/** Validates the identity that will be stored: the current record overlaid with the requested changes. */
export function assertTaxIdentity(changes, current = {}) {
  const merged = {
    npwp: changes.npwp !== undefined ? changes.npwp : current.npwp,
    nik: changes.nik !== undefined ? changes.nik : current.nik,
    nitku: changes.nitku !== undefined ? changes.nitku : current.nitku,
    isPkp: changes.isPkp !== undefined ? changes.isPkp : current.isPkp,
  };
  const error = taxIdentityError(merged) ?? (merged.isPkp && !merged.npwp && !merged.nik ? 'Pengusaha Kena Pajak (PKP) wajib memiliki NPWP atau NIK' : null);
  if (error) throw new AppError(400, 'INVALID_TAX_IDENTITY', error);
}

/** Shows only the last four digits, for lists and logs. */
export function maskTaxNumber(value) {
  if (!value) return null;
  return `${'•'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`;
}
