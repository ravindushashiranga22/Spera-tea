import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadDbEnv, loadEnv } from '../src/config/env.js';

const pepper = randomBytes(32).toString('base64');
const app = { MONGODB_URI: 'mongodb://localhost:27017/?replicaSet=rs0', APP_ORIGIN: 'http://localhost:3000', PASSWORD_PEPPER: pepper };

describe('loadDbEnv', () => {
  it('parses a valid configuration with defaults', () => {
    expect(loadDbEnv({ MONGODB_URI: 'mongodb://localhost:27017/?replicaSet=rs0' })).toEqual({
      NODE_ENV: 'development',
      MONGODB_URI: 'mongodb://localhost:27017/?replicaSet=rs0',
      MONGODB_DB_NAME: 'spera_tea_dev',
    });
  });

  it('fails fast when the URI is missing', () => {
    expect(() => loadDbEnv({})).toThrow(ConfigError);
  });

  it('rejects other URI schemes and invalid database names', () => {
    expect(() => loadDbEnv({ MONGODB_URI: 'http://localhost' })).toThrow(/MONGODB_URI/);
    expect(() => loadDbEnv({ MONGODB_URI: 'mongodb://h', MONGODB_DB_NAME: 'bad name!' })).toThrow(/MONGODB_DB_NAME/);
  });

  it('requires TLS for plain mongodb:// URIs in production', () => {
    expect(() => loadDbEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://db:27017/' })).toThrow(/TLS/);
    expect(loadDbEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://db:27017/?tls=true' }).NODE_ENV).toBe('production');
    expect(loadDbEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb+srv://cluster.example.net/' }).NODE_ENV).toBe('production');
  });

  it('never echoes the connection string (it may contain credentials)', () => {
    try {
      loadDbEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://admin:SuperSecret123@db:27017/' });
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).not.toContain('SuperSecret123');
    }
  });
});

describe('loadEnv (API server)', () => {
  it('parses a valid configuration and decodes the pepper', () => {
    const env = loadEnv(app);
    expect(env.PASSWORD_PEPPER).toBeInstanceOf(Buffer);
    expect(env.PASSWORD_PEPPER.length).toBe(32);
    expect(env.APP_ORIGIN).toBe('http://localhost:3000');
    expect(env.PORT).toBe(4000);
  });

  it('requires a pepper of at least 256 bits, and never echoes it', () => {
    expect(() => loadEnv({ ...app, PASSWORD_PEPPER: undefined })).toThrow(/PASSWORD_PEPPER/);
    const short = randomBytes(16).toString('base64');
    try {
      loadEnv({ ...app, PASSWORD_PEPPER: short });
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).toMatch(/PASSWORD_PEPPER/);
      expect((err as Error).message).not.toContain(short);
    }
    expect(() => loadEnv({ ...app, PASSWORD_PEPPER: 'not base64 at all!!' })).toThrow(/PASSWORD_PEPPER/);
  });

  it('treats blank variables as unset, as Compose passes them', () => {
    const env = loadEnv({ ...app, PASSWORD_PEPPER_PREVIOUS: '', SESSION_IDLE_HOURS: '', LOG_LEVEL: '  ' });
    expect(env.PASSWORD_PEPPER_PREVIOUS).toBeUndefined();
    expect(env.SESSION_IDLE_HOURS).toBe(12);
    expect(env.LOG_LEVEL).toBe('info');
    // A blank required secret is still missing.
    expect(() => loadEnv({ ...app, PASSWORD_PEPPER: '' })).toThrow(/PASSWORD_PEPPER/);
  });

  it('accepts the production settings the container stack passes', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.mongodb.net/?retryWrites=true&w=majority',
      MONGODB_DB_NAME: 'spera_tea',
      APP_ORIGIN: 'https://tea.example.com',
      TRUST_PROXY_HOPS: '1',
      PASSWORD_PEPPER: pepper,
      PASSWORD_PEPPER_PREVIOUS: '',
    });
    expect(env.APP_ORIGIN).toBe('https://tea.example.com');
    expect(env.TRUST_PROXY_HOPS).toBe(1);
  });

  it('rejects a previous pepper equal to the current one', () => {
    expect(() => loadEnv({ ...app, PASSWORD_PEPPER_PREVIOUS: pepper })).toThrow(/PASSWORD_PEPPER_PREVIOUS/);
  });

  it('requires an https app origin in production', () => {
    const prod = { ...app, NODE_ENV: 'production', MONGODB_URI: 'mongodb+srv://c.example.net/' };
    expect(() => loadEnv(prod)).toThrow(/APP_ORIGIN/);
    expect(loadEnv({ ...prod, APP_ORIGIN: 'https://tea.example.com/' }).APP_ORIGIN).toBe('https://tea.example.com');
  });
});

describe('Web Push (VAPID) settings', () => {
  const base = {
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://localhost:27017/',
    APP_ORIGIN: 'http://localhost:3000',
    PASSWORD_PEPPER: randomBytes(32).toString('base64'),
  };
  const vapid = {
    VAPID_PUBLIC_KEY: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url'),
    VAPID_PRIVATE_KEY: randomBytes(32).toString('base64url'),
    VAPID_SUBJECT: 'mailto:it@example.com',
  };

  it('is optional', () => {
    expect(loadEnv(base).VAPID_PUBLIC_KEY).toBeUndefined();
  });

  it('accepts a full set of keys', () => {
    expect(loadEnv({ ...base, ...vapid }).VAPID_SUBJECT).toBe('mailto:it@example.com');
    expect(loadEnv({ ...base, ...vapid, VAPID_SUBJECT: 'https://tea.example.com' }).VAPID_SUBJECT).toBe('https://tea.example.com');
  });

  it('needs all three together', () => {
    expect(() => loadEnv({ ...base, VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY })).toThrow(/must be set together/);
  });

  it('rejects wrong key sizes and subjects without echoing the private key', () => {
    expect(() => loadEnv({ ...base, ...vapid, VAPID_PUBLIC_KEY: randomBytes(32).toString('base64url') })).toThrow(/VAPID_PUBLIC_KEY/);
    expect(() => loadEnv({ ...base, ...vapid, VAPID_SUBJECT: 'it@example.com' })).toThrow(/VAPID_SUBJECT/);
    const bad = randomBytes(31).toString('base64url');
    try {
      loadEnv({ ...base, ...vapid, VAPID_PRIVATE_KEY: bad });
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).toMatch(/VAPID_PRIVATE_KEY/);
      expect((err as Error).message).not.toContain(bad);
    }
  });
});
