import { z } from 'zod';

const dbFields = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z
    .string()
    .min(1, 'is required')
    .refine((v) => v.startsWith('mongodb://') || v.startsWith('mongodb+srv://'), 'must start with mongodb:// or mongodb+srv://'),
  MONGODB_DB_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,38}$/, 'must be 1-38 letters, digits, _ or -')
    .default('spera_tea_dev'),
};

/** A base64 secret that decodes to at least 32 bytes (256 bits). */
const secret256 = z
  .string()
  .min(1, 'is required')
  .transform((v, ctx) => {
    const buf = Buffer.from(v, 'base64');
    if (buf.length < 32 || buf.toString('base64').replace(/=+$/, '') !== v.replace(/=+$/, '')) {
      ctx.addIssue({ code: 'custom', message: 'must be base64 of at least 32 random bytes' });
      return z.NEVER;
    }
    return buf;
  });

/** base64url text decoding to exactly `bytes` bytes (VAPID keys). */
const base64urlKey = (bytes: number) =>
  z.string().refine((v) => /^[A-Za-z0-9_-]+$/.test(v) && Buffer.from(v, 'base64url').length === bytes, `must be a base64url key of ${bytes} bytes`);

const appFields = {
  ...dbFields,
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  /** The only origin allowed to make state-changing requests (the web app). */
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
  /** Express `trust proxy`: number of reverse-proxy hops in front of the API. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Server-side secret mixed into every password hash (ADR-007). Store in a secrets manager. */
  PASSWORD_PEPPER: secret256,
  /** Previous pepper during rotation; users are re-hashed with the current one on next login. */
  PASSWORD_PEPPER_PREVIOUS: secret256.optional(),
  SESSION_IDLE_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  /**
   * Requests per minute per signed-in session (or per IP when signed out) across the whole API. Keyed by
   * session so an office behind one NAT address is not throttled as a single client.
   */
  API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(10_000).default(300),
  /**
   * Web Push (VAPID) keys, from `npm run push:keys -w @spera-tea/api`. Set all three or none; without
   * them phone notifications are off and the web app hides the option.
   */
  VAPID_PUBLIC_KEY: base64urlKey(65).optional(),
  VAPID_PRIVATE_KEY: base64urlKey(32).optional(),
  /**
   * Turns menu names and descriptions into Sinhala and Tamil (docs/menu-images.md#automatic-translation).
   * `mymemory`: built-in dictionary, then the free MyMemory service (no key; only the English menu text is
   * sent). `off`: built-in dictionary only.
   */
  TRANSLATION_SERVICE: z.enum(['mymemory', 'off']).default('mymemory'),
  /** Contact for push services about this sender: mailto:it@example.com or an https:// URL. */
  VAPID_SUBJECT: z
    .string()
    .refine((v) => /^mailto:[^@\s]+@[^@\s]+$/.test(v) || /^https:\/\/[^\s]+$/.test(v), 'must be a mailto: address or an https:// URL')
    .optional(),
};

function productionRules(env: { NODE_ENV: string; MONGODB_URI: string }, ctx: z.RefinementCtx): void {
  if (
    env.NODE_ENV === 'production' &&
    env.MONGODB_URI.startsWith('mongodb://') &&
    !/[?&](tls|ssl)=true(&|$)/i.test(env.MONGODB_URI)
  ) {
    ctx.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'must use TLS in production (mongodb+srv:// or tls=true)' });
  }
}

const dbEnvSchema = z.object(dbFields).superRefine(productionRules);
const appEnvSchema = z
  .object(appFields)
  .superRefine(productionRules)
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.APP_ORIGIN.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'must be https in production' });
    }
    const vapid = [env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT].filter(Boolean).length;
    if (vapid !== 0 && vapid !== 3) {
      ctx.addIssue({ code: 'custom', path: ['VAPID_PUBLIC_KEY'], message: 'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together' });
    }
    if (env.PASSWORD_PEPPER_PREVIOUS && env.PASSWORD_PEPPER_PREVIOUS.equals(env.PASSWORD_PEPPER)) {
      ctx.addIssue({ code: 'custom', path: ['PASSWORD_PEPPER_PREVIOUS'], message: 'must differ from PASSWORD_PEPPER' });
    }
  });

/** Database-only configuration (migrations, seed). */
export type DbEnv = z.infer<typeof dbEnvSchema>;
/** Full API server configuration. */
export type Env = z.infer<typeof appEnvSchema>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function parse<T>(schema: z.ZodType<T>, source: NodeJS.ProcessEnv): T {
  // An empty variable means "not set" (Compose passes `${VAR:-}` as an empty string), so defaults and
  // optional settings behave the same whether a variable is absent or blank.
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const result = schema.safeParse(present);
  if (!result.success) {
    // Names the variable and the rule; never echoes values (connection strings and secrets).
    const problems = result.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`);
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }
  return result.data;
}

export function loadDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return parse(dbEnvSchema, source);
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parse(appEnvSchema, source);
}

/** Loads `.env` from the working directory if present (development convenience). */
export function loadDotEnvFile(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    // No .env file: rely on the real environment.
  }
}
