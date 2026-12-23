import { taxIdentityValues } from '../utils/tax-identity.js';
import { VendorRepository } from '../repositories/vendor-repository.js';
import { AppError } from '../utils/errors.js';
import { assertTaxIdentity, TAX_IDENTITY_FIELDS } from '../utils/tax-identity.js';

const repository = new VendorRepository();

export function createVendorService({ vendorRepository = repository } = {}) {
  return {
    list(query) {
      return vendorRepository.findPage(query);
    },

    async create(input) {
      const values = { ...input, ...taxIdentityValues(input) };
      assertTaxIdentity(values);
      return vendorRepository.create(values);
    },

    async update(id, input) {
      const values = { ...input, ...taxIdentityValues(input) };
      if (TAX_IDENTITY_FIELDS.some((field) => Object.hasOwn(values, field))) {
        const current = await vendorRepository.findById(id);
        if (!current) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Vendor record not found');
        assertTaxIdentity(values, typeof current.get === 'function' ? current.get({ plain: true }) : current);
      }
      const vendor = await vendorRepository.update(id, values);
      if (!vendor) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Vendor record not found');
      return vendor;
    },

    async deactivate(id) {
      const vendor = await vendorRepository.deactivate(id);
      if (!vendor) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Vendor record not found');
      return vendor;
    }
  };
}

export const vendorService = createVendorService();
