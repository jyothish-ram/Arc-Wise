/**
 * @arc-wise/core — Crypto barrel export
 * @module crypto
 */

export { SecureVault } from './vault.js';
export {
  deriveKey,
  encryptData,
  decryptData,
  generateSalt,
  generateIV,
  toBase64,
  fromBase64,
} from './key-derivation.js';
