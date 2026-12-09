function plainCustomer(customer) {
  return typeof customer.get === 'function' ? customer.get({ plain: true }) : customer;
}

export function customerDto(customer) {
  const row = plainCustomer(customer);
  return {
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
