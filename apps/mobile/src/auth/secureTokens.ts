import * as SecureStore from 'expo-secure-store'

const ACCESS = 'lcm.accessToken'
const REFRESH = 'lcm.refreshToken'
const SLUG = 'lcm.tenantSlug'
const BIOMETRIC = 'lcm.biometricEnabled'
const APPEARANCE = 'lcm.appearance'

export async function saveTokens(access: string, refresh: string | null) {
  await SecureStore.setItemAsync(ACCESS, access)
  if (refresh) await SecureStore.setItemAsync(REFRESH, refresh)
  else await SecureStore.deleteItemAsync(REFRESH)
}

export async function getAccessToken() {
  return SecureStore.getItemAsync(ACCESS)
}

export async function getRefreshToken() {
  return SecureStore.getItemAsync(REFRESH)
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync(ACCESS)
  await SecureStore.deleteItemAsync(REFRESH)
}

export async function saveTenantSlug(slug: string) {
  await SecureStore.setItemAsync(SLUG, slug.trim().toLowerCase())
}

export async function getTenantSlug() {
  return SecureStore.getItemAsync(SLUG)
}

export async function setBiometricEnabled(enabled: boolean) {
  await SecureStore.setItemAsync(BIOMETRIC, enabled ? '1' : '0')
}

export async function isBiometricEnabled() {
  return (await SecureStore.getItemAsync(BIOMETRIC)) === '1'
}

export async function saveAppearanceJson(slug: string, json: string) {
  await SecureStore.setItemAsync(`${APPEARANCE}.${slug}`, json)
}

export async function loadAppearanceJson(slug: string) {
  return SecureStore.getItemAsync(`${APPEARANCE}.${slug}`)
}
