import { safeStorage } from 'electron'

/**
 * Encrypts secrets (refresh tokens) with the OS keychain via Electron safeStorage
 * (DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux).
 * Tokens are never written in plain text: if no OS encryption is available we refuse to persist them.
 */
export function canEncrypt(): boolean {
  try { return safeStorage.isEncryptionAvailable() } catch { return false }
}
export function encrypt(plain: string): string | null {
  if (!canEncrypt()) return null
  return safeStorage.encryptString(plain).toString('base64')
}
export function decrypt(b64: string): string | null {
  try { return safeStorage.decryptString(Buffer.from(b64, 'base64')) } catch { return null }
}
