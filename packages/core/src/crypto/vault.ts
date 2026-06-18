/**
 * @arc-wise/core — Secure vault for API key storage
 *
 * Encrypts sensitive data (API keys, tokens) using AES-256-GCM with a
 * master password. The encrypted blob is stored in `chrome.storage.local`.
 *
 * @module crypto/vault
 */

import type { EncryptedPayload, VaultConfig, VaultEntry } from '../types.js';
import { DEFAULT_VAULT_CONFIG, STORAGE_KEYS } from '../constants.js';
import { VaultError } from '../utils/errors.js';
import {
  deriveKey,
  decryptData,
  encryptData,
  fromBase64,
  generateIV,
  generateSalt,
  toBase64,
} from './key-derivation.js';

/** Current encrypted payload schema version. */
const VAULT_VERSION = 1;

/**
 * Thin wrapper around `chrome.storage.local` for testability.
 * Falls back to an in-memory Map when chrome.storage is unavailable.
 */
class StorageAdapter {
  private readonly fallback = new Map<string, unknown>();

  private get isAvailable(): boolean {
    return typeof chrome !== 'undefined' && !!chrome?.storage?.local;
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (this.isAvailable) {
      const result = await chrome.storage.local.get(key);
      return result[key] as T | undefined;
    }
    return this.fallback.get(key) as T | undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    if (this.isAvailable) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      this.fallback.set(key, value);
    }
  }

  async remove(key: string): Promise<void> {
    if (this.isAvailable) {
      await chrome.storage.local.remove(key);
    } else {
      this.fallback.delete(key);
    }
  }
}

/**
 * Encrypted vault for storing sensitive credentials.
 *
 * Lifecycle:
 * 1. {@link initialize} — first-time setup (creates the vault with a password)
 * 2. {@link unlock} — unlock with the master password
 * 3. {@link store} / {@link retrieve} / {@link delete_} — CRUD while unlocked
 * 4. {@link lock} — re-lock the vault (clears the key from memory)
 *
 * The vault auto-locks after a configurable timeout.
 *
 * @example
 * ```ts
 * const vault = new SecureVault();
 * await vault.initialize('my-master-password');
 *
 * await vault.store('openai_api_key', 'sk-...');
 * const key = await vault.retrieve('openai_api_key');
 *
 * vault.lock();
 * ```
 */
export class SecureVault {
  private readonly storage = new StorageAdapter();
  private readonly config: VaultConfig;

  /** Derived encryption key (only present while unlocked). */
  private encryptionKey: CryptoKey | null = null;

  /** Decrypted entries cache (only present while unlocked). */
  private entries: Map<string, VaultEntry> | null = null;

  /** Salt used for the current vault (loaded from storage). */
  private currentSalt: Uint8Array | null = null;

  /** Auto-lock timeout handle. */
  private autoLockTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config?: Partial<VaultConfig>) {
    this.config = { ...DEFAULT_VAULT_CONFIG, ...config };
  }

  /**
   * Initialise a new vault with a master password.
   *
   * Creates an empty encrypted payload and persists it. If a vault
   * already exists, this will overwrite it.
   *
   * @param masterPassword - The master password to protect the vault.
   * @throws {VaultError} If initialisation fails.
   */
  async initialize(masterPassword: string): Promise<void> {
    if (!masterPassword) {
      throw new VaultError('INVALID_PASSWORD', 'Master password cannot be empty.');
    }

    const salt = generateSalt(this.config.saltLength);
    const key = await deriveKey(masterPassword, salt, this.config.pbkdf2Iterations);

    // Encrypt an empty entries map
    const emptyEntries = JSON.stringify({});
    const iv = generateIV();
    const ciphertext = await encryptData(key, iv, emptyEntries);

    const payload: EncryptedPayload = {
      ciphertext: toBase64(ciphertext),
      iv: toBase64(iv),
      salt: toBase64(salt),
      iterations: this.config.pbkdf2Iterations,
      version: VAULT_VERSION,
    };

    await this.storage.set(STORAGE_KEYS.VAULT_PAYLOAD, payload);

    // Auto-unlock after initialisation
    this.encryptionKey = key;
    this.entries = new Map();
    this.currentSalt = salt;
    this.resetAutoLockTimer();
  }

  /**
   * Unlock the vault with the master password.
   *
   * Derives the encryption key and decrypts the stored entries into
   * memory.
   *
   * @param masterPassword - The master password.
   * @throws {VaultError} If the vault doesn't exist or the password is wrong.
   */
  async unlock(masterPassword: string): Promise<void> {
    const payload = await this.storage.get<EncryptedPayload>(STORAGE_KEYS.VAULT_PAYLOAD);

    if (!payload) {
      throw new VaultError(
        'VAULT_NOT_FOUND',
        'No vault exists. Call initialize() first.',
      );
    }

    const salt = fromBase64(payload.salt);
    const iv = fromBase64(payload.iv);
    const ciphertext = fromBase64(payload.ciphertext);
    const iterations = payload.iterations || this.config.pbkdf2Iterations;

    const key = await deriveKey(masterPassword, salt, iterations);

    // Attempt decryption — this will throw VaultError if the password is wrong
    const ciphertextBuffer = new ArrayBuffer(ciphertext.byteLength);
    new Uint8Array(ciphertextBuffer).set(ciphertext);
    const decryptedJson = await decryptData(key, iv, ciphertextBuffer);

    let entriesRecord: Record<string, VaultEntry>;
    try {
      entriesRecord = JSON.parse(decryptedJson) as Record<string, VaultEntry>;
    } catch {
      throw new VaultError('CORRUPTED', 'Vault data is corrupted — cannot parse entries.');
    }

    this.encryptionKey = key;
    this.currentSalt = salt;
    this.entries = new Map(Object.entries(entriesRecord));
    this.resetAutoLockTimer();
  }

  /**
   * Lock the vault — clear the encryption key and decrypted entries
   * from memory.
   */
  lock(): void {
    this.encryptionKey = null;
    this.entries = null;
    this.currentSalt = null;
    this.clearAutoLockTimer();
  }

  /**
   * Whether the vault is currently locked.
   */
  isLocked(): boolean {
    return this.encryptionKey === null;
  }

  /**
   * Store a key-value pair in the vault.
   *
   * @param key - Identifier (e.g. "openai_api_key").
   * @param value - The sensitive value to encrypt.
   * @throws {VaultError} If the vault is locked.
   */
  async store(key: string, value: string): Promise<void> {
    this.assertUnlocked();

    const entry: VaultEntry = {
      key,
      value,
      updatedAt: new Date().toISOString(),
    };

    this.entries!.set(key, entry);
    await this.persistEntries();
    this.resetAutoLockTimer();
  }

  /**
   * Retrieve a value from the vault.
   *
   * @param key - The key to look up.
   * @returns The decrypted value, or `undefined` if not found.
   * @throws {VaultError} If the vault is locked.
   */
  retrieve(key: string): string | undefined {
    this.assertUnlocked();
    this.resetAutoLockTimer();
    return this.entries!.get(key)?.value;
  }

  /**
   * Delete a key from the vault.
   *
   * @param key - The key to delete.
   * @returns `true` if the key existed and was deleted.
   * @throws {VaultError} If the vault is locked.
   */
  async delete(key: string): Promise<boolean> {
    this.assertUnlocked();

    const existed = this.entries!.delete(key);
    if (existed) {
      await this.persistEntries();
    }
    this.resetAutoLockTimer();
    return existed;
  }

  /**
   * List all keys stored in the vault (not the values).
   *
   * @returns Array of key identifiers.
   * @throws {VaultError} If the vault is locked.
   */
  listKeys(): string[] {
    this.assertUnlocked();
    this.resetAutoLockTimer();
    return [...this.entries!.keys()];
  }

  /**
   * Check whether a vault exists in storage.
   */
  async exists(): Promise<boolean> {
    const payload = await this.storage.get<EncryptedPayload>(STORAGE_KEYS.VAULT_PAYLOAD);
    return payload !== undefined;
  }

  /**
   * Permanently destroy the vault and all stored data.
   *
   * @throws {VaultError} This is irreversible.
   */
  async destroy(): Promise<void> {
    this.lock();
    await this.storage.remove(STORAGE_KEYS.VAULT_PAYLOAD);
  }

  /**
   * Change the master password. Re-encrypts all entries with the
   * new password.
   *
   * @param currentPassword - The current master password.
   * @param newPassword - The new master password.
   * @throws {VaultError} If the vault is locked or the current password is wrong.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    // Unlock with current password to validate it
    if (this.isLocked()) {
      await this.unlock(currentPassword);
    }

    if (!newPassword) {
      throw new VaultError('INVALID_PASSWORD', 'New password cannot be empty.');
    }

    // Generate new salt and key
    const newSalt = generateSalt(this.config.saltLength);
    const newKey = await deriveKey(newPassword, newSalt, this.config.pbkdf2Iterations);

    // Re-encrypt with new key
    this.encryptionKey = newKey;
    this.currentSalt = newSalt;
    await this.persistEntries();
    this.resetAutoLockTimer();
  }

  // ── Private helpers ────────────────────────────────────────────────────

  /**
   * Ensure the vault is unlocked before performing operations.
   */
  private assertUnlocked(): void {
    if (this.isLocked()) {
      throw new VaultError(
        'VAULT_LOCKED',
        'Vault is locked. Call unlock() before accessing entries.',
      );
    }
  }

  /**
   * Encrypt and persist the current entries to storage.
   */
  private async persistEntries(): Promise<void> {
    if (!this.encryptionKey || !this.entries || !this.currentSalt) {
      throw new VaultError('VAULT_LOCKED', 'Cannot persist — vault is locked.');
    }

    const entriesObj: Record<string, VaultEntry> = {};
    for (const [key, entry] of this.entries) {
      entriesObj[key] = entry;
    }

    const json = JSON.stringify(entriesObj);
    const iv = generateIV();
    const ciphertext = await encryptData(this.encryptionKey, iv, json);

    const payload: EncryptedPayload = {
      ciphertext: toBase64(ciphertext),
      iv: toBase64(iv),
      salt: toBase64(this.currentSalt),
      iterations: this.config.pbkdf2Iterations,
      version: VAULT_VERSION,
    };

    await this.storage.set(STORAGE_KEYS.VAULT_PAYLOAD, payload);
  }

  /**
   * Reset the auto-lock timer.
   */
  private resetAutoLockTimer(): void {
    this.clearAutoLockTimer();

    if (this.config.autoLockTimeoutMs > 0) {
      this.autoLockTimer = setTimeout(() => {
        this.lock();
      }, this.config.autoLockTimeoutMs);
    }
  }

  /**
   * Clear the auto-lock timer.
   */
  private clearAutoLockTimer(): void {
    if (this.autoLockTimer !== null) {
      clearTimeout(this.autoLockTimer);
      this.autoLockTimer = null;
    }
  }
}
