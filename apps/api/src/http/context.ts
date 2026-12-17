import type { Env } from '../config/env.js';
import type { Logger } from '../lib/logger.js';
import type { PasswordHasher } from '../services/passwords.js';
import type { SessionConfig } from '../services/sessions.js';
import type { Translator } from '../services/translate.js';

export interface AppDeps {
  env: Env;
  logger: Logger;
  hasher: PasswordHasher;
  sessions: SessionConfig;
  cookieName: string;
  cookieSecure: boolean;
  /** Menu text into Sinhala and Tamil (dictionary, then optionally MyMemory). */
  translator: Translator;
}
