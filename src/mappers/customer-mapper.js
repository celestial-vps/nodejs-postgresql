import { taxIdentityValues } from '../utils/tax-identity.js';
function mapCustomerFields(input) {
  return Object.fromEntries(
    Object.entries({
      name: input.name,
      phone: input.phone,
      email: input.email,
      address: input.address,
      notes: input.notes,
      customerCode: input.customerCode === undefined ? undefined : input.customerCode || null,
      customerType: input.customerType,
      companyName: input.companyName,
      creditLimit: input.creditLimit,
      creditTermDays: input.creditTermDays,
      latitude: input.latitude,
      longitude: input.longitude,
      salesmanId: input.salesmanId,
      active: input.active,
      ...taxIdentityValues(input)
    }).filter(([, value]) => value !== undefined)
  );
}

export const customerCreateMapper = mapCustomerFields;
export const customerUpdateMapper = mapCustomerFields;
