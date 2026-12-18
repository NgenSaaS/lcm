import * as LocalAuthentication from 'expo-local-authentication'
import { isBiometricEnabled } from './secureTokens'

export async function canUseBiometrics() {
  const hasHardware = await LocalAuthentication.hasHardwareAsync()
  const enrolled = await LocalAuthentication.isEnrolledAsync()
  return hasHardware && enrolled
}

/** Soft lock gate — returns true if unlocked or biometric not enabled. */
export async function unlockWithBiometrics(prompt = 'Unlock Boss Console') {
  try {
    if (!(await isBiometricEnabled())) return true
    if (!(await canUseBiometrics())) return true
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    })
    return result.success
  } catch {
    return true
  }
}
