/**
 * @arc-wise/core — PBKDF2 key derivation
 *
 * Derives AES-256-GCM encryption keys from a user-provided master
 * password using PBKDF2 with SHA-256.
 *
 * Uses the Web Crypto API exclusively — no Node.js crypto module.
 *
 * @module crypto/key-derivation
 */

import { DEFAULT_VAULT_CONFIG } from '../constants.js';
import { VaultError } from '../utils/errors.js';

/**
 * Generate a cryptographically random salt.
 *
 * @param length - Salt length in bytes (default: 16).
 * @returns The salt as a Uint8Array.
 */
export function generateSalt(length: number = DEFAULT_VAULT_CONFIG.saltLength): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

/**
 * Generate a cryptographically random initialisation vector for AES-GCM.
 *
 * @returns A 12-byte IV as a Uint8Array.
 */
export function generateIV(): Uint8Array {
  // AES-GCM recommends a 12-byte (96-bit) IV
  return crypto.getRandomValues(new Uint8Array(12));
}

/**
 * Derive an AES-256-GCM key from a password and salt using PBKDF2.
 *
 * @param password - The user's master password.
 * @param salt - The salt (should be stored alongside the ciphertext).
 * @param iterations - PBKDF2 iteration count (default: 100,000).
 * @returns A CryptoKey suitable for AES-256-GCM encrypt/decrypt.
 *
 * @throws {VaultError} If key derivation fails.
 */
export async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_VAULT_CONFIG.pbkdf2Iterations,
): Promise<CryptoKey> {
  try {
    // Import the password as raw key material
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false, // not extractable
      ['deriveKey'],
    );

    // Derive AES-256-GCM key
    const derivedKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      {
        name: 'AES-GCM',
        length: 256,
      },
      false, // not extractable
      ['encrypt', 'decrypt'],
    );

    return derivedKey;
  } catch (error) {
    throw new VaultError(
      'KEY_DERIVATION_FAILED',
      `Failed to derive encryption key: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error instanceof Error ? error : undefined },
    );
  }
}

/**
 * Encrypt data using AES-256-GCM.
 *
 * @param key - The AES-256-GCM CryptoKey.
 * @param iv - The initialisation vector (12 bytes).
 * @param plaintext - The data to encrypt.
 * @returns The ciphertext as an ArrayBuffer.
 */
export async function encryptData(
  key: CryptoKey,
  iv: Uint8Array,
  plaintext: string,
): Promise<ArrayBuffer> {
  const encoder = new TextEncoder();
  return crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoder.encode(plaintext),
  );
}

/**
 * Decrypt data using AES-256-GCM.
 *
 * @param key - The AES-256-GCM CryptoKey.
 * @param iv - The initialisation vector used during encryption.
 * @param ciphertext - The encrypted data.
 * @returns The decrypted plaintext string.
 *
 * @throws {VaultError} If decryption fails (wrong password or corrupted data).
 */
export async function decryptData(
  key: CryptoKey,
  iv: Uint8Array,
  ciphertext: ArrayBuffer,
): Promise<string> {
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext,
    );
    const decoder = new TextDecoder();
    return decoder.decode(plaintext);
  } catch (error) {
    throw new VaultError(
      'DECRYPTION_FAILED',
      'Decryption failed — wrong password or corrupted data.',
      { cause: error instanceof Error ? error : undefined },
    );
  }
}

/**
 * Encode a Uint8Array or ArrayBuffer to a base64 string.
 */
export function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/**
 * Decode a base64 string to a Uint8Array.
 */
export function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
