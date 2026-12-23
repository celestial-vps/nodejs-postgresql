import { PosBusinessPolicyDataRepository } from '../repositories/pos-business-policy-data-repository.js';
const dataRepository = new PosBusinessPolicyDataRepository();

export const defaultPosBusinessPolicy = Object.freeze({
  id: 1,
  currencyPerPoint: '1.00',
  spendPerEarnedPoint: '10000.00',
  silverTierPoints: 1000,
  goldTierPoints: 5000,
  platinumTierPoints: 20000,
  minimumMarginPercent: '0.00'
});

export async function getPosBusinessPolicy(transaction) {
  const policy = await dataRepository.getPosBusinessPolicyPosBusinessPolicyFindByPk(transaction);
  if (!policy) throw new Error('POS business policy is missing; apply database migration 028-pos-business-policies');
  return policy.get ? policy.get({ plain: true }) : policy;
}
