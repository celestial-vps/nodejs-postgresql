export function salesmanCreateMapper(input) {
  return Object.fromEntries(Object.entries({
    name: input.name,
    email: input.email,
    password: input.password,
    phone: input.phone,
    employeeCode: input.employeeCode,
    territory: input.territory,
    commissionRate: input.commissionRate,
    role: 'salesman',
    ...(input.active === undefined ? {} : { active: input.active })
  }).filter(([, value]) => value !== undefined));
}

export function salesmanUpdateMapper(input) {
  return Object.fromEntries(
    Object.entries({
      name: input.name,
      email: input.email,
      phone: input.phone,
      employeeCode: input.employeeCode,
      territory: input.territory,
      commissionRate: input.commissionRate,
      active: input.active
    }).filter(([, value]) => value !== undefined)
  );
}
