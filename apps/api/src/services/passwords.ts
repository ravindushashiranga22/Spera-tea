import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

/**
 * Password hashing (ADR-007, post-quantum posture).
 *
 * Passwords are one-way hashed, never encrypted: nothing (classical or quantum) can "decrypt" them,
 * because no key exists that turns a hash back into a password.
 *
 * - Argon2id (RFC 9106), memory-hard, 128-bit random salt, 256-bit output. Grover's algorithm at best
 *   halves the bit-security of a hash preimage search (256 → 128 bits); memory-hardness additionally
 *   makes large quantum or classical guessing machines expensive.
 * - Keyed with a 256-bit server secret ("pepper") through Argon2's `secret` input. A stolen database is
 *   useless for offline guessing without the pepper, which lives only in the secrets manager.
 *   A 256-bit symmetric key keeps ~128-bit security against quantum attackers.
 * - Pepper rotation: hashes made with the previous pepper still verify and are re-hashed on login.
 */

export interface HashParams {
  memoryCost: number; // KiB
  timeCost: number;
  parallelism: number;
}

/** Production parameters: 64 MiB, 3 passes, 1 lane – above the OWASP minimum (19 MiB, t=2, p=1). */
export const PRODUCTION_HASH_PARAMS: HashParams = { memoryCost: 65_536, timeCost: 3, parallelism: 1 };

/**
 * Cheaper parameters for automated tests only (same algorithm, salt, output size and pepper).
 * Never used outside NODE_ENV=test.
 */
export const TEST_HASH_PARAMS: HashParams = { memoryCost: 4_096, timeCost: 1, parallelism: 1 };

export const HASH_LENGTH_BYTES = 32;
export const SALT_LENGTH_BYTES = 16;

export interface PasswordHasherOptions {
  pepper: Buffer;
  previousPepper?: Buffer | undefined;
  params: HashParams;
}

export interface VerifyResult {
  ok: boolean;
  /** True when the stored hash should be replaced (old pepper or outdated parameters). */
  needsRehash: boolean;
}

export class PasswordHasher {
  private readonly dummyHash: Promise<string>;

  constructor(private readonly options: PasswordHasherOptions) {
    if (options.pepper.length < 32) throw new Error('Password pepper must be at least 32 bytes');
    // Used to spend the same time when an account does not exist (prevents user enumeration by timing).
    this.dummyHash = this.hash(randomBytes(24).toString('base64url'));
  }

  hash(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      ...this.options.params,
      hashLength: HASH_LENGTH_BYTES,
      salt: randomBytes(SALT_LENGTH_BYTES),
      secret: this.options.pepper,
    });
  }

  async verify(storedHash: string, password: string): Promise<VerifyResult> {
    if (!storedHash.startsWith('$argon2id$')) return { ok: false, needsRehash: false };
    if (await argon2.verify(storedHash, password, { secret: this.options.pepper })) {
      return { ok: true, needsRehash: argon2.needsRehash(storedHash, this.options.params) };
    }
    if (this.options.previousPepper && (await argon2.verify(storedHash, password, { secret: this.options.previousPepper }))) {
      return { ok: true, needsRehash: true };
    }
    return { ok: false, needsRehash: false };
  }

  /** Burns comparable CPU/memory when the user does not exist. Always resolves to false. */
  async verifyAgainstDummy(password: string): Promise<false> {
    await argon2.verify(await this.dummyHash, password, { secret: this.options.pepper });
    return false;
  }
}

/** One-time temporary password for new accounts and admin resets (24 chars, 144 bits). */
export function generateTemporaryPassword(): string {
  return randomBytes(18).toString('base64url');
}
