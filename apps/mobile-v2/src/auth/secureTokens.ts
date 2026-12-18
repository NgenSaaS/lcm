import * as SecureStore from 'expo-secure-store'
import AsyncStorage from '@react-native-async-storage/async-storage'

const ACCESS = 'field.accessToken'
const REFRESH = 'field.refreshToken'
const SLUG = 'field.tenantSlug'
const BASE = 'field.tenantBaseUrl'
const BIOMETRIC = 'field.biometricEnabled'
const APPEARANCE = 'field.appearance'
const BRANDING = 'field.branding'
const ROLE = 'field.lastRole'
const QUEUE_KEY = 'field.offline.mutationQueue'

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

export async function saveTenantBaseUrl(url: string) {
  await SecureStore.setItemAsync(BASE, url.replace(/\/$/, ''))
}

export async function getTenantBaseUrl() {
  return SecureStore.getItemAsync(BASE)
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

export async function saveBrandingJson(slug: string, json: string) {
  await SecureStore.setItemAsync(`${BRANDING}.${slug}`, json)
}

export async function loadBrandingJson(slug: string) {
  return SecureStore.getItemAsync(`${BRANDING}.${slug}`)
}

export async function saveLastRole(role: string) {
  await SecureStore.setItemAsync(ROLE, role)
}

export async function getLastRole() {
  return SecureStore.getItemAsync(ROLE)
}

export async function loadMutationQueue(): Promise<string> {
  return (await AsyncStorage.getItem(QUEUE_KEY)) || '[]'
}

export async function saveMutationQueue(json: string) {
  await AsyncStorage.setItem(QUEUE_KEY, json)
}
