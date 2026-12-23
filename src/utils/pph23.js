import { AppError } from './errors.js';

/**
 * PPh Pasal 23 rates (UU PPh Pasal 23 ayat 1). Rates are percentages of the gross amount (DPP)
 * excluding VAT. Without NPWP (or NIK used as NPWP) the rate is 100% higher (ayat 1a).
 * The official e-Bupot object code is entered by the user; the category only drives the rate.
 */
export const PPH23_CATEGORIES = {
  services: { rate: 2, label: 'Imbalan jasa (teknik, manajemen, konsultan, dan jasa lain)' },
  rent: { rate: 2, label: 'Sewa harta selain tanah dan/atau bangunan' },
  dividend: { rate: 15, label: 'Dividen' },
  interest: { rate: 15, label: 'Bunga' },
  royalty: { rate: 15, label: 'Royalti' },
  prize: { rate: 15, label: 'Hadiah, penghargaan, bonus' }
};

/**
 * @param {{ category: string, baseCents: number, hasTaxId: boolean }} input
 * @returns {{ rate: number, amountCents: number, withoutTaxId: boolean }}
 * The withheld amount is rounded down to whole rupiah, as amounts on a bukti potong are whole rupiah.
 */
export function computePph23({ category, baseCents, hasTaxId }) {
  const definition = PPH23_CATEGORIES[category];
  if (!definition) throw new AppError(400, 'INVALID_PPH23_CATEGORY', 'Jenis objek PPh 23 tidak dikenal');
  if (!Number.isInteger(baseCents) || baseCents <= 0) throw new AppError(400, 'INVALID_PPH23_BASE', 'DPP PPh 23 harus lebih dari nol');
  const rate = hasTaxId ? definition.rate : definition.rate * 2;
  const amountCents = Math.floor((baseCents * rate) / 100 / 100) * 100;
  if (amountCents <= 0) throw new AppError(400, 'PPH23_AMOUNT_TOO_SMALL', 'PPh 23 yang dipotong kurang dari Rp1; periksa DPP');
  return { rate, amountCents, withoutTaxId: !hasTaxId };
}

/** Tax period (masa pajak) of a withholding is the month of payment. */
export const taxPeriodOf = (isoDate) => isoDate.slice(0, 7);
