export function userRoleCreateMapper(input) {
  return {
    code: input.code,
    name: input.name,
    active: input.active
  };
}

export function userRoleDto(role) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    active: role.active
  };
}
