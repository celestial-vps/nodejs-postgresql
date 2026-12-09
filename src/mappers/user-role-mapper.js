export function userRoleCreateMapper(input) {
  return {
    code: input.code,
    name: input.name,
    permissions: input.permissions ?? [],
    active: input.active
  };
}

export function userRoleDto(role) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    permissions: role.permissions ?? [],
    active: role.active
  };
}
