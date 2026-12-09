function plainSalesman(salesman) {
  return typeof salesman.get === 'function' ? salesman.get({ plain: true }) : salesman;
}

export function salesmanDto(salesman) {
  const row = plainSalesman(salesman);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: 'salesman',
    phone: row.phone ?? null,
    employeeCode: row.employeeCode ?? null,
    territory: row.territory ?? null,
    commissionRate: row.commissionRate === null || row.commissionRate === undefined
      ? null
      : Number(row.commissionRate),
    imageId: null,
    imageUrl: row.imageUrl ?? null,
    active: row.active,
    branchIds: (row.branches ?? []).map((branch) => branch.id)
  };
}
