export function userCreateMapper(input, passwordHash, role) {
  return {
    name: input.name,
    email: input.email,
    passwordHash,
    role: role.code,
    roleId: role.id,
    phone: input.phone,
    employeeCode: input.employeeCode || null,
    territory: input.territory,
    commissionRate: input.commissionRate,
    maxTransactionAmount: input.maxTransactionAmount ?? null,
    active: input.active
  };
}

export function userDto(user, role = user.role) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role,
    phone: user.phone ?? null,
    employeeCode: user.employeeCode ?? null,
    territory: user.territory ?? null,
    commissionRate: user.commissionRate === null || user.commissionRate === undefined
      ? null
      : Number(user.commissionRate),
    maxTransactionAmount: user.maxTransactionAmount === null || user.maxTransactionAmount === undefined
      ? null
      : Number(user.maxTransactionAmount),
    imageId: null,
    imageUrl: user.imageUrl ?? null,
    active: user.active,
    branchIds: (user.branches ?? []).map((branch) => branch.id)
  };
}
