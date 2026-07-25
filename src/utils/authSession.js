/** True when a session user is present (cookie auth) or legacy in-memory JWT (local mode). */
export function selectIsAuthenticated(state) {
  return Boolean(state?.auth?.user || state?.auth?.token)
}
