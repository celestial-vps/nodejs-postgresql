import { UnitConversion, UnitOfMeasure } from '../src/config/models.js';

const unitDefinitions = [
  { code: 'pcs', name: 'Buah', dimension: 'jumlah' },
  { code: 'lusin', name: 'Lusin', dimension: 'jumlah' },
  { code: 'kodi', name: 'Kodi', dimension: 'jumlah' },
  { code: 'gross', name: 'Gross', dimension: 'jumlah' },
  { code: 'ons', name: 'Ons', dimension: 'massa' },
  { code: 'kg', name: 'Kilogram', dimension: 'massa' },
  { code: 'g', name: 'Gram', dimension: 'massa' },
  { code: 'mg', name: 'Miligram', dimension: 'massa' },
  { code: 'l', name: 'Liter', dimension: 'volume' },
  { code: 'ml', name: 'Mililiter', dimension: 'volume' },
  { code: 'm', name: 'Meter', dimension: 'panjang' },
  { code: 'cm', name: 'Sentimeter', dimension: 'panjang' },
  { code: 'mm', name: 'Milimeter', dimension: 'panjang' },
];

const conversionDefinitions = [
  ['kg', 'g', 1000], ['g', 'kg', 0.001],
  ['g', 'mg', 1000], ['mg', 'g', 0.001],
  ['l', 'ml', 1000], ['ml', 'l', 0.001],
  ['m', 'cm', 100], ['cm', 'm', 0.01],
  ['cm', 'mm', 10], ['mm', 'cm', 0.1],
  ['lusin', 'pcs', 12], ['pcs', 'lusin', 1 / 12],
  ['kodi', 'pcs', 20], ['pcs', 'kodi', 1 / 20],
  ['gross', 'pcs', 144], ['pcs', 'gross', 1 / 144],
  ['ons', 'g', 100], ['g', 'ons', 0.01],
];

export async function seedUnitCatalog(transaction) {
  const unitByCode = new Map();
  let unitsAdded = 0;
  let conversionsAdded = 0;

  for (const definition of unitDefinitions) {
    const [unit, created] = await UnitOfMeasure.findOrCreate({
      where: { code: definition.code },
      defaults: { ...definition, active: true },
      transaction,
    });
    unitByCode.set(definition.code, unit);
    if (created) unitsAdded += 1;
  }

  for (const [fromCode, toCode, factor] of conversionDefinitions) {
    const [conversion, created] = await UnitConversion.findOrCreate({
      where: { fromUnitId: unitByCode.get(fromCode).id, toUnitId: unitByCode.get(toCode).id },
      defaults: { factor },
      transaction,
    });
    if (created) conversionsAdded += 1;
  }

  return { unitsAdded, conversionsAdded };
}
