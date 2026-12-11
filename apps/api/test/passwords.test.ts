import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  HASH_LENGTH_BYTES,
  PRODUCTION_HASH_PARAMS,
  PasswordHasher,
  TEST_HASH_PARAMS,
  generateTemporaryPassword,
} from '../src/services/passwords.js';

const pepperA = randomBytes(32);
const pepperB = randomBytes(32);

describe('PasswordHasher (ADR-007)', () => {
  const hasher = new PasswordHasher({ pepper: pepperA, params: TEST_HASH_PARAMS });

  it('produces Argon2id hashes with a 256-bit output and a unique salt', async () => {
    const a = await hasher.hash('correct horse battery');
    const b = await hasher.hash('correct horse battery');
    expect(a).toMatch(/^\$argon2id\$v=19\$/);
    expect(a).not.toBe(b);
    const digest = a.split('$').pop()!;
    expect(Buffer.from(digest, 'base64').length).toBe(HASH_LENGTH_BYTES);
    const salt = a.split('$')[4]!;
    expect(Buffer.from(salt, 'base64').length).toBe(16);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const h = await hasher.hash('correct horse battery');
    expect(await hasher.verify(h, 'correct horse battery')).toEqual({ ok: true, needsRehash: false });
    expect((await hasher.verify(h, 'correct horse batterY')).ok).toBe(false);
  });

  it('is keyed: a hash cannot be verified without the server pepper', async () => {
    const h = await hasher.hash('correct horse battery');
    const otherServer = new PasswordHasher({ pepper: pepperB, params: TEST_HASH_PARAMS });
    expect((await otherServer.verify(h, 'correct horse battery')).ok).toBe(false);
  });

  it('supports pepper rotation and asks for a re-hash', async () => {
    const h = await hasher.hash('correct horse battery');
    const rotated = new PasswordHasher({ pepper: pepperB, previousPepper: pepperA, params: TEST_HASH_PARAMS });
    expect(await rotated.verify(h, 'correct horse battery')).toEqual({ ok: true, needsRehash: true });
  });

  it('asks for a re-hash when parameters are strengthened', async () => {
    const h = await hasher.hash('correct horse battery');
    const stronger = new PasswordHasher({ pepper: pepperA, params: { ...TEST_HASH_PARAMS, timeCost: 2 } });
    expect(await stronger.verify(h, 'correct horse battery')).toEqual({ ok: true, needsRehash: true });
  });

  it('rejects non-Argon2id stored values and short peppers', async () => {
    expect((await hasher.verify('$2b$10$abcdefghijklmnopqrstuv', 'x')).ok).toBe(false);
    expect(() => new PasswordHasher({ pepper: randomBytes(16), params: TEST_HASH_PARAMS })).toThrow();
  });

  it('production parameters meet or exceed the OWASP Argon2id minimum', () => {
    expect(PRODUCTION_HASH_PARAMS.memoryCost).toBeGreaterThanOrEqual(19_456);
    expect(PRODUCTION_HASH_PARAMS.timeCost).toBeGreaterThanOrEqual(2);
  });

  it('temporary passwords are long and random', () => {
    const a = generateTemporaryPassword();
    expect(a).toHaveLength(24);
    expect(a).not.toBe(generateTemporaryPassword());
  });
});
