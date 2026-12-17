import { SESSION_COOKIE } from '@spera-tea/shared';
import type { Env } from './config/env.js';
import type { AppDeps } from './http/context.js';
import type { Logger } from './lib/logger.js';
import { PRODUCTION_HASH_PARAMS, PasswordHasher, TEST_HASH_PARAMS } from './services/passwords.js';
import { createTranslator } from './services/translate.js';

export function createDeps(env: Env, logger: Logger): AppDeps {
  const secure = env.NODE_ENV === 'production';
  return {
    env,
    logger,
    hasher: new PasswordHasher({
      pepper: env.PASSWORD_PEPPER,
      previousPepper: env.PASSWORD_PEPPER_PREVIOUS,
      params: env.NODE_ENV === 'test' ? TEST_HASH_PARAMS : PRODUCTION_HASH_PARAMS,
    }),
    sessions: {
      idleMs: env.SESSION_IDLE_HOURS * 60 * 60 * 1000,
      absoluteMs: env.SESSION_ABSOLUTE_DAYS * 24 * 60 * 60 * 1000,
    },
    cookieName: secure ? SESSION_COOKIE.secure : SESSION_COOKIE.insecure,
    cookieSecure: secure,
    // Tests never call the outside service; they use the dictionary or a stand-in.
    translator: createTranslator(env.NODE_ENV === 'test' ? 'off' : env.TRANSLATION_SERVICE, logger),
  };
}
