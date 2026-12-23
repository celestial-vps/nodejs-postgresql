function plainCustomer(customer) {
  return typeof customer.get === 'function' ? customer.get({ plain: true }) : customer;
}

/** Tax numbers include personal data (NIK, individual NPWP), so they are only sent to administrators. */
export function customerTaxIdentityDto(row) {
  return {
    npwp: row.npwp ?? null,
    nik: row.nik ?? null,
    nitku: row.nitku ?? null,
    taxName: row.taxName ?? null,
    taxAddress: row.taxAddress ?? null,
    isPkp: Boolean(row.isPkp)
  };
}
export function customerDto(customer, { includeTaxIdentity = false } = {}) {
  const row = plainCustomer(customer);
  return {
    ...(includeTaxIdentity ? { taxIdentity: customerTaxIdentityDto(row) } : {}),
    id: row.id,
    name: row.name,
    phone: row.phone ?? null,
    email: row.email ?? null,
    address: row.address ?? null,
    notes: row.notes ?? null,
    customerCode: row.customerCode ?? null,
    customerType: row.customerType ?? null,
    companyName: row.companyName ?? null,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    loyaltyPoints: row.loyaltyPoints ?? 0,
    membershipTier: row.membershipTier ?? 'standard',
    storeCreditBalance: row.storeCreditBalance ?? '0.00',
    creditLimit: row.creditLimit ?? null,
    creditTermDays: row.creditTermDays ?? 30,
    imageId: null,
    imageUrl: row.imageUrl ?? null,
    salesmanId: row.salesmanId,
    salesmanName: row.salesman?.name ?? row.salesmanName ?? null,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
