export function authDto(user, accessToken, refreshToken) {
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active
    },
    accessToken,
    refreshToken
  };
}
