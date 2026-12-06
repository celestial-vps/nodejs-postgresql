import { VendorRepository } from '../repositories/vendor-repository.js';
import { AppError } from '../utils/errors.js';

const repository = new VendorRepository();

export function createVendorService({ vendorRepository = repository } = {}) {
  return {
    list(query) {
      return vendorRepository.findPage(query);
    },

    create(input) {
      return vendorRepository.create(input);
    },

    async update(id, input) {
      const vendor = await vendorRepository.update(id, input);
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
